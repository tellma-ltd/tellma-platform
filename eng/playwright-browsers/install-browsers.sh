#!/usr/bin/env bash
#
# Installs Playwright browsers and, on Linux, the OS packages they need, so that an outage of the
# Ubuntu apt mirrors, or of a third-party apt source the runner image lists, does not by itself
# fail a CI run. README.md beside this script explains the behaviour on each path.
#
# Usage:
#   install-browsers.sh <browser>... -- <playwright CLI command>...
#
# <browser> is chromium, firefox or webkit. The words after `--` invoke the Playwright CLI whose
# version the caller pins, directly and not through a package manager (see step 2), for example:
#   install-browsers.sh chromium -- client/node_modules/.bin/playwright
#   install-browsers.sh chromium -- pwsh test/apps/Tellma.Identity.E2E/bin/Release/net10.0/playwright.ps1

set -euo pipefail

# --- Tunables -----------------------------------------------------------------------------------
# A healthy `install-deps` takes seconds on a hosted runner. When the mirrors' host names stop
# resolving, apt waits about 20 seconds on each lookup and one run takes eight minutes or more
# before it gives up, so each attempt is cut short and only one retry is made: enough to ride out
# a blip, and bounded at a little over five minutes when the outage lasts. A mirror that answers
# slowly is another matter: WebKit's packages are 140 MB, which can take longer than that limit. Once
# an attempt has shown packages arriving, the next one may use what is left of the budget. All the
# attempts and delays share the budget, and only a last repair can run a little over it, which leaves
# room in a 15-minute step for the browser download and the launch probe.
readonly deps_attempts=2
readonly deps_attempt_timeout_seconds=150
readonly deps_retry_delay_seconds=20
readonly deps_budget_seconds=660
# An attempt with less time than this is not worth starting.
readonly deps_least_attempt_seconds=30
# Finishing the packages that a stopped attempt left half installed takes seconds. Its dpkg can
# outlive it for a moment, and holds the lock until it ends.
readonly deps_repair_timeout_seconds=60
readonly deps_repair_lock_tries=12
readonly deps_repair_lock_delay_seconds=5
# A headless launch and a screenshot of a blank page take a few seconds.
readonly probe_timeout_seconds=120
# Where the runner's extra apt sources live, and the suffix that sets one aside: apt reads only
# files ending in .list or .sources there, and passes over a name ending in .disabled silently.
readonly apt_sources_dir=/etc/apt/sources.list.d
readonly set_aside_suffix=.install-browsers.disabled

# Prints the usage to stderr.
usage() {
  echo "Usage: $0 <chromium|firefox|webkit>... -- <playwright CLI command>..." >&2
}

# Prints, one per line, the URI of each apt source that the `apt-get update` in an attempt's output
# could not read, as apt names it in its Err lines and in its closing errors and warnings: for
# example https://packages.microsoft.com/ubuntu/26.04/prod for "Err:6 https://packages.microsoft.com
# /ubuntu/26.04/prod resolute InRelease" or for "E: Failed to fetch https://packages.microsoft.com
# /ubuntu/26.04/prod/dists/resolute/InRelease  403  Forbidden".
failed_apt_sources() {
  sed -n \
    -e 's|^Err:[0-9][0-9]* \([a-z+]*:[^ ]*\) .*|\1|p' \
    -e "s|^[EW]: The repository '\([a-z+]*:[^ ]*\) .*|\1|p" \
    -e 's|^[EW]: Failed to fetch \([a-z+]*:[^ ]*\)/dists/.*|\1|p' \
    -e 's|^W: GPG error: \([a-z+]*:[^ ]*\) .*|\1|p' \
    "$1" | sed 's|/*$||' | sort -u
}

# Succeeds when a source URI is Ubuntu's own: its host is ubuntu.com or one of its subdomains, as
# every Ubuntu archive, security and ports mirror is. A URI whose host cannot be read counts as
# Ubuntu's, so it is never set aside.
is_ubuntu_source() {
  local host
  [[ $1 == *://* ]] || return 0
  host=${1#*://}
  host=${host%%/*}
  host=${host##*@}
  host=${host%%:*}
  [[ $host == ubuntu.com || $host == *.ubuntu.com ]]
}

# Succeeds when an attempt's output shows apt fetching or unpacking the packages themselves, which
# it does only after it has announced their size: the mirrors work, however slowly. The lines of
# `apt-get update` come before that announcement and prove nothing about the packages.
packages_were_arriving() {
  awk '
    /^Need to get / { announced = 1 }
    announced && /^(Get:[0-9]+ https?:|Selecting previously unselected package |Unpacking |Setting up )/ { arriving = 1 }
    END { exit !arriving }
  ' "$1"
}

# Finishes the packages that a stopped attempt left half installed: apt refuses to do anything until
# that is done, so without it a retry fails at once. Does nothing when there is nothing to finish.
# Uses as_root, set in step 2. Nothing here may wait for an answer that nobody can give.
finish_half_installed_packages() {
  local as_dpkg=("${as_root[@]}" env DEBIAN_FRONTEND=noninteractive timeout --kill-after=15 "$deps_repair_timeout_seconds")
  local try status
  for ((try = 1; try <= deps_repair_lock_tries; try++)); do
    status=0
    "${as_dpkg[@]}" dpkg --configure -a </dev/null || status=$?
    # 0 is done. 2 is dpkg's status for an error of its own, a lock held by the stopped attempt's
    # dpkg among them, which ends by itself. Anything else is a package that cannot be configured.
    ((status == 2)) || break
    sleep "$deps_repair_lock_delay_seconds"
  done
  # A package unpacked before one it depends on cannot be configured: apt fetches what is missing.
  ((status == 0)) || "${as_dpkg[@]}" apt-get -y --fix-broken install </dev/null
}

# Prints the files in the extra apt sources folder that define a source URI, leaving out any file
# that also names an Ubuntu host or the runner's Ubuntu mirror list, so that setting the file aside
# can never take an Ubuntu source with it.
apt_source_files() {
  local file
  for file in "$apt_sources_dir"/*.list "$apt_sources_dir"/*.sources; do
    [[ -f $file ]] || continue
    grep -qF -- "$1" "$file" || continue
    grep -qE 'ubuntu\.com|apt-mirrors\.txt' "$file" && continue
    printf '%s\n' "$file"
  done
}

# --- Arguments: the browsers, then `--`, then the Playwright CLI command ------------------------
browsers=()
while (($# > 0)) && [[ $1 != -- ]]; do
  case $1 in
    chromium | firefox | webkit) browsers+=("$1") ;;
    *)
      echo "::error::Unsupported browser '$1': expected chromium, firefox or webkit." >&2
      exit 2
      ;;
  esac
  shift
done
if ((${#browsers[@]} == 0)) || (($# < 2)); then
  usage
  exit 2
fi
shift # the `--`
cli=("$@")

# The CLI must not be started through a package manager, because step 2 runs it as root. sudo
# resets the environment (HOME, CI and the package manager's own variables), so a package manager
# run as root sees another configuration and another store than the install that built
# node_modules. pnpm 11, for one, checks the install before every `exec` and, finding it out of
# date for root, tries to remove node_modules and reinstall it: without a terminal it aborts, and
# with CI=true passed through it would rebuild the workspace as root. The workspace's own bin shim
# (node_modules/.bin/playwright) runs the same pinned CLI with node alone.
launcher=${cli[0]##*/}
launcher=$(printf '%s' "${launcher%.*}" | tr '[:upper:]' '[:lower:]')
case $launcher in
  pnpm | pnpx | npm | npx | yarn | corepack | bun | bunx)
    echo "::error::The Playwright CLI command starts with the package manager '${cli[0]}', which the OS-dependency step would run as root. Pass the CLI itself, such as the package's node_modules/.bin/playwright." >&2
    exit 2
    ;;
esac

# --- Scratch files, and what the script puts back when it ends ----------------------------------
# The OS-dependency attempts' output and the launch probe's screenshots and logs go to one scratch
# folder. A third-party apt source that step 2 sets aside is put back on exit, whatever the outcome,
# so later steps find apt configured as the runner image had it.
work_dir=$(mktemp -d)
set_aside_sources=()
as_root=()
cleanup() {
  local file
  if ((${#set_aside_sources[@]} > 0)); then
    for file in "${set_aside_sources[@]}"; do
      "${as_root[@]}" mv -f -- "$file$set_aside_suffix" "$file" ||
        echo "::warning title=Playwright OS dependencies::Could not put the apt source $file back." >&2
    done
  fi
  rm -rf "$work_dir"
}
trap cleanup EXIT

# --- 1. The browser builds ----------------------------------------------------------------------
# Downloaded without `--with-deps`, so the download, which comes from Playwright's CDN and not from
# the apt mirrors, succeeds or fails on its own.
echo "==> Installing ${browsers[*]}"
if ! "${cli[@]}" install "${browsers[@]}"; then
  echo "::error title=Playwright browsers::Could not download ${browsers[*]}." >&2
  exit 1
fi

# --- 2. The OS dependencies (Linux only) --------------------------------------------------------
# One of: present (nothing was missing), installed, unavailable (apt failed on every attempt, or
# could not run for want of root or passwordless sudo), or
# not-applicable (not Linux: the apt mirrors are a Linux concern, and the Windows and macOS runner
# images carry what the browsers need).
deps_status=not-applicable
if [[ $(uname -s) == Linux ]]; then
  # The dry run asks apt, from its local package lists and without touching the network, which of
  # the packages Playwright wants are not installed yet. It exits 0 only when none is missing, and
  # then apt is not needed at all.
  echo "==> Checking the OS dependencies of ${browsers[*]}"
  if dry_run_output=$("${cli[@]}" install-deps --dry-run "${browsers[@]}" 2>&1); then
    printf '%s\n' "$dry_run_output"
    deps_status=present
  else
    printf '%s\n' "$dry_run_output"

    # Playwright lists each missing package on its own line, indented by two spaces. The list
    # only enriches the warning below, so a change in that format costs nothing but detail.
    missing_packages=$(printf '%s\n' "$dry_run_output" | sed -n 's/^  \([^ ][^ ]*\)$/\1/p' | paste -sd ' ' -)

    # The time limit must run as root. Playwright's installer runs apt as root (through sudo when it
    # is not root itself), and a `timeout` running as the runner user is not allowed to signal root
    # processes: on expiry it would end the CLI but leave apt running, still holding the apt lock
    # against the retry and installing packages into the middle of the test steps. A root `timeout`
    # can end both: the CLI, seeing uid 0, runs apt directly, in the process group that `timeout`
    # signals and then kills. Only a dpkg that apt has started survives for a moment, because apt
    # gives it a session of its own; the repair before a retry waits for it. `sudo -n` never
    # prompts: where sudo needs a password, as on a developer's machine, it fails at once instead of
    # hanging on a prompt it cannot show. `env PATH=...` keeps the CLI's runtime (node, pwsh)
    # resolvable past sudo's reset PATH; the rest of the environment stays reset, which is why the
    # CLI is never a package manager (above).
    if (($(id -u) == 0)); then
      as_root=()
    elif command -v sudo >/dev/null && sudo -n true 2>/dev/null; then
      as_root=(sudo -n env "PATH=$PATH")
    else
      as_root=(unavailable)
    fi

    if [[ ${as_root[*]} == unavailable ]]; then
      deps_status=unavailable
      echo "::warning title=Playwright OS dependencies::Cannot install the OS dependencies of ${browsers[*]}: that needs root or passwordless sudo, which CI runners have. On a developer machine, run the CLI's install-deps under sudo by hand. Still missing: ${missing_packages:-see the log}. Continuing only if every browser launches without them."
    else
      # Bounded retries, each attempt cut off by the root `timeout` above. Each attempt's output is
      # shown as it comes and kept, so a failed one can be read for the apt sources it could not
      # reach and for whether packages were arriving.
      attempts=$deps_attempts
      attempt_timeout=$deps_attempt_timeout_seconds
      deadline=$((SECONDS + deps_budget_seconds))
      for ((attempt = 1; ; attempt++)); do
        # --- Before a retry: the repair, then what the budget still allows ---
        if ((attempt > 1)); then
          finish_half_installed_packages ||
            echo "::warning title=Playwright OS dependencies::The packages that attempt $((attempt - 1)) left half installed could not be finished, so the retry may fail for that reason."
          # Packages were arriving, so the mirrors are slow rather than out. The retry goes on from the
          # packages already downloaded, which apt keeps.
          left=$((deadline - SECONDS))
          if ((left < attempt_timeout)) || packages_were_arriving "$attempt_log"; then
            attempt_timeout=$left
          fi
          if ((attempt_timeout < deps_least_attempt_seconds)); then
            deps_status=unavailable
            ((attempt -= 1))
            break
          fi
        fi

        echo "==> Installing the OS dependencies (attempt $attempt of $attempts, for at most ${attempt_timeout}s)"
        attempt_log="$work_dir/install-deps-$attempt.log"
        if "${as_root[@]}" timeout --kill-after=15 "$attempt_timeout" "${cli[@]}" install-deps "${browsers[@]}" 2>&1 | tee "$attempt_log"; then
          deps_status=installed
          break
        fi

        # `install-deps` runs `apt-get update` first, and one unreachable source fails the whole
        # update, so a third-party repository the runner image lists (packages.microsoft.com, say,
        # refusing a cloud region with 403 and "no longer signed") would block the Ubuntu packages
        # the browsers need on every attempt. When every source the update could not read is a
        # third party's, each defined in a file of its own, those files are set aside and one more
        # attempt runs at once without them: the browsers need nothing from them. A failed Ubuntu
        # source is never set aside, so an Ubuntu mirror outage still takes the bounded retries
        # below and, failing those, the launch probe's verdict.
        failed_sources=()
        while IFS= read -r source; do
          failed_sources+=("$source")
        done < <(failed_apt_sources "$attempt_log")
        aside=()
        for source in "${failed_sources[@]}"; do
          files=""
          is_ubuntu_source "$source" || files=$(apt_source_files "$source")
          if [[ -z $files ]]; then
            # Ubuntu's own, or not in a file that can be set aside: nothing is set aside.
            aside=()
            break
          fi
          while IFS= read -r file; do
            aside+=("$file")
          done <<<"$files"
        done
        if ((${#aside[@]} > 0)); then
          moved=()
          while IFS= read -r file; do
            if "${as_root[@]}" mv -f -- "$file" "$file$set_aside_suffix"; then
              set_aside_sources+=("$file")
              moved+=("$file")
            fi
          done < <(printf '%s\n' "${aside[@]}" | sort -u)
          if ((${#moved[@]} > 0)); then
            echo "::warning title=Playwright OS dependencies::apt could not read ${failed_sources[*]}, none of them an Ubuntu source: retrying at once with ${moved[*]} set aside until this step ends."
            ((attempts += 1))
            continue
          fi
        fi

        if ((attempt >= attempts)); then
          deps_status=unavailable
          break
        fi
        echo "Attempt $attempt failed; retrying in ${deps_retry_delay_seconds}s."
        sleep "$deps_retry_delay_seconds"
      done

      # Out of attempts. Not fatal yet: the runner image usually carries every shared library the
      # browsers link against, and what apt could not add is often only fonts. The launch probe
      # below decides; the warning keeps the degraded install visible on the run's summary page.
      if [[ $deps_status == unavailable ]]; then
        echo "::warning title=Playwright OS dependencies::Could not install the OS dependencies of ${browsers[*]} after $attempt attempts (each attempt's output is in the log; an unreachable apt mirror is the usual cause). Still missing: ${missing_packages:-see the log}. Continuing only if every browser launches without them; a test that needs one of them (a font, for instance) can still fail."
      fi
    fi
  fi
fi

# --- 3. The launch probe ------------------------------------------------------------------------
# Each browser opens a small page headlessly and saves a screenshot of it, through the same CLI and
# so the same Playwright version the tests use. A missing shared library makes the launch fail here,
# with Playwright's own list of what is missing, rather than in the middle of a test run.
#
# The screenshot waits for the page to render a frame. A screenshot copies the frame the browser
# last received from the page, and the CLI takes it as soon as the page has loaded: for
# about:blank that can be before the first frame exists, and Chromium then fails the capture with
# "Unable to capture screenshot" although the browser launched and loaded the page. The probe
# page marks its body from a second animation-frame callback, which runs only after the frame
# that the first callback preceded has been produced, and the CLI waits for that mark before
# capturing. The page has no spaces, quotes or `#`, so it passes intact through every CLI
# wrapper and stays a single data: URL.
readonly probe_page='data:text/html,<p>probe</p><script>requestAnimationFrame(()=>requestAnimationFrame(()=>document.body.dataset.painted=1))</script>'
readonly probe_painted_selector='body[data-painted]'
probe_dir="$work_dir/probe"
mkdir -p "$probe_dir"
failed_browsers=()
for browser in "${browsers[@]}"; do
  echo "==> Launching $browser"
  screenshot="$probe_dir/$browser.png"
  probe_log="$probe_dir/$browser.log"
  # Playwright's pw:browser debug channel adds the browser process's own output (its launch line,
  # anything it writes to stderr, how it exited) to the CLI's. The log is printed only when the
  # probe fails, so a failure can be diagnosed from the run log and a pass stays one line.
  if DEBUG=pw:browser timeout --kill-after=15 "$probe_timeout_seconds" "${cli[@]}" screenshot \
    --browser "$browser" --wait-for-selector "$probe_painted_selector" "$probe_page" "$screenshot" \
    >"$probe_log" 2>&1 && [[ -s $screenshot ]]; then
    echo "$browser launched."
  else
    cat "$probe_log"
    failed_browsers+=("$browser")
  fi
done

# A browser that fails the probe (it cannot launch, load the page or render it) fails the step
# whatever happened before: when the dependencies could not be installed, the outage is a real
# problem for this run after all.
if ((${#failed_browsers[@]} > 0)); then
  case $deps_status in
    unavailable) reason="and the OS dependencies they need could not be installed (see the warning above)" ;;
    not-applicable) reason="see the Playwright error above" ;;
    *) reason="although their OS dependencies are $deps_status" ;;
  esac
  echo "::error title=Playwright browsers::${failed_browsers[*]} failed the launch probe, $reason." >&2
  exit 1
fi

echo "==> ${browsers[*]} installed and launching (OS dependencies: $deps_status)."
