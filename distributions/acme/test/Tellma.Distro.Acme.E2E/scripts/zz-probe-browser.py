"""Temporary diagnosis: makes one installed Firefox report a message its channel took for a repeat of a different one."""
import shutil, sys, zipfile
path = sys.argv[1]
name = 'chrome/juggler/content/SimpleChannel.js'
src = zipfile.ZipFile(path)
text = src.read(name).decode()
def sub(old, new):
    global text
    assert text.count(old) == 1, (text.count(old), old)
    text = text.replace(old, new)
sub("      if (this._bufferedResponses.has(data.requestId)) {\n",
    "      if (this._bufferedResponses.has(data.requestId)) {\n        const now = data.methodName + ' ' + JSON.stringify(data.params).slice(0, 200), then = this._probe?.get(data.requestId);\n        if (now !== then) dump('PROBE-DROPPED #' + data.requestId + ' ' + now + ' as a repeat of ' + then + ' peer ' + this._connectedToUID + '\\n');\n")
sub("      const namespace = data.namespace;\n",
    "      const namespace = data.namespace;\n      (this._probe ??= new Map()).set(data.requestId, data.methodName + ' ' + JSON.stringify(data.params).slice(0, 200));\n")
with zipfile.ZipFile(path + '.new', 'w', zipfile.ZIP_STORED) as dst:
    for i in src.infolist():
        dst.writestr(i.filename, text.encode() if i.filename == name else src.read(i.filename))
src.close()
shutil.move(path + '.new', path)
