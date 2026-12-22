# Playwright browsers

`install-browsers.sh` installs the Playwright browsers a CI job needs and, on Linux, the OS packages
they depend on, so that an outage of the Ubuntu apt mirrors does not by itself fail the job. It
replaces `playwright install --with-deps`, which fails the whole step the moment apt cannot reach a
mirror, even when the runner image already carries every library the browsers link against and
only a few optional fonts were missing.

## Running

Pass the browsers, then `--`, then the command that runs the Playwright CLI. The caller picks the
CLI, so the browser builds always match the Playwright version the tests run with: the .NET one from
the E2E project's build output, or the Node one that `pnpm install` linked into the package's
`node_modules/.bin`.

```bash
# From the repository root, on Linux or on Windows under Git Bash:
bash eng/playwright-browsers/install-browsers.sh chromium -- client/node_modules/.bin/playwright
bash eng/playwright-browsers/install-browsers.sh chromium -- pwsh test/apps/Tellma.Identity.E2E/bin/Release/net10.0/playwright.ps1
```

The browsers are `chromium`, `firefox` and `webkit`.

The command must run the CLI itself, not through a package manager: the script refuses one that
starts with `pnpm`, `npm`, `npx`, `yarn`, `corepack` or `bun`. The OS-dependency step runs the CLI
as root, and sudo resets the environment, so a package manager run there sees another
configuration and another store than the install that built `node_modules`. pnpm 11 checks the
install before every `exec`; as root it finds it out of date and tries to remove and reinstall
`node_modules`, which fails without a terminal (`ERR_PNPM_ABORTED_REMOVE_MODULES_DIR_NO_TTY`) and,
with `CI=true`, would rebuild the workspace as root. The bin shim runs the same pinned CLI with
`node` alone.

The apt step is meant for CI. It runs Playwright's `install-deps` as root, through `sudo -n`, which
a hosted runner allows without a password. Where sudo asks for a password, as on most developer
machines, the script does not prompt: it warns that it cannot install the OS dependencies and
leaves the decision to the launch probe. To install them on such a machine, run the CLI's
`install-deps` under sudo by hand, for example
`sudo env "PATH=$PATH" client/node_modules/.bin/playwright install-deps chromium`.

## What it does

1. **Download the browsers** with `playwright install <browsers>`, without `--with-deps`. The builds
   come from Playwright's CDN, not from the apt mirrors; a failed download fails the step.
2. **Install the OS dependencies** (Linux only). A dry run (`install-deps --dry-run`) first asks
   apt, from its local package lists, whether anything is missing; when nothing is, apt is not
   touched. Otherwise `install-deps` runs up to twice, 20 seconds apart. Each attempt runs under a
   `timeout` that is itself root, so that after 150 seconds it stops apt as well as the CLI. When
   every attempt fails, or root is not available without a password, the script emits a
   `::warning::` that names the packages still missing, and carries on to the probe instead of
   failing.

   Before a retry, `dpkg --configure -a` finishes whatever the stopped attempt left half installed;
   without it apt refuses every later install. It waits up to a minute for a `dpkg` that outlived
   the attempt, and when a package still lacks one it depends on, `apt-get --fix-broken install`
   fetches it.

   When the last attempt's output shows packages arriving, the mirrors are slow rather than out, so
   the retry may use all that is left of a budget of 11 minutes, usually about 8, and goes on from
   the packages already downloaded. The attempts and delays share that budget, and only a last
   repair can run a little over it, so a step that calls the script needs a limit of about 15
   minutes. A full outage never shows packages, so it still ends after a little over five. Not
   covered: a mirror so slow that `apt-get update` alone takes the whole first attempt gets 150
   seconds again.

   `install-deps` starts with `apt-get update`, which fails as a whole when any one source cannot
   be read, so a third-party repository on the runner image (`packages.microsoft.com`, for one,
   which has refused some cloud regions with 403 and "no longer signed") would otherwise block the
   Ubuntu packages on every attempt. After a failed attempt the script reads its output for the
   sources apt could not read. When none of them is Ubuntu's own (a host of `ubuntu.com`) and each
   is defined in a file of its own under `/etc/apt/sources.list.d`, it sets those files aside
   (renamed with a `.disabled` suffix, which apt passes over silently), warns with their names,
   and runs one more attempt at once. The files are put back when the script exits, whatever the
   outcome. A failed Ubuntu source is never set aside: an Ubuntu mirror outage still takes the
   bounded retries and then the launch probe's verdict.
3. **Probe each browser**: launch it headlessly through the same CLI, open a small `data:` page and
   screenshot it once the page has rendered a frame. A browser that cannot launch fails the step,
   whatever happened in step 2. The probe waits for the frame because the CLI otherwise takes the
   screenshot as soon as the page has loaded, which for `about:blank` can come before the page's
   first frame. Chromium then fails the capture ("Unable to capture screenshot") although the
   browser launched. The page marks itself from a second `requestAnimationFrame` callback, which
   runs only after a frame has been produced, and the CLI's `--wait-for-selector` waits for that
   mark. A passing probe prints one line. A failing one prints the CLI's output together with the
   browser process's own log (Playwright's `pw:browser` debug channel).

## Outcomes

| apt mirrors | Libraries on the runner | Result |
| --- | --- | --- |
| Reachable | Any | Dependencies installed, the browsers launch, the step passes. |
| Reachable, but a third-party source fails | Any | That source's file is set aside with a warning, the retry installs the dependencies, the step passes. |
| Reachable but slow | Any | The first attempt is stopped, the retry gets the time left of the budget and usually installs the dependencies; if not, as for unreachable mirrors. |
| Unreachable | All present (only fonts or other optional packages missing) | A warning on the run's summary page; the browsers launch; the step passes. |
| Unreachable | A shared library missing | The launch probe fails with Playwright's list of missing libraries; the step fails. |
| Any | Nothing missing | apt is skipped; the browsers launch; the step passes. |

When a run passes with the warning, a test that depends on a package that could not be installed
(a CJK or Thai font, for instance) can still fail later; the warning names the packages to look at.

Windows and macOS skip step 2: the apt mirrors are a Linux concern, the Windows CI jobs never asked
for `--with-deps`, and those runner images carry what the browsers need. The probe still runs.
