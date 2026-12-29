"""Writes Blink/engine.json: where the engine functions Socket calls sit in the pinned Blink build.
Run once per new base app: blink-symbols.py base.ipa Blink/engine.json"""
import json, struct, sys, uuid, zipfile

NAMES = {
    "allowScripts": "__ZN7content15RenderFrameHost24AllowInjectingJavaScriptEv",
    "run": "__ZN3web15ContentWebState21ExecuteUserJavaScriptEP8NSString",
    "title": "__ZNK3web15ContentWebState8GetTitleEv",
    "url": "__ZNK3web15ContentWebState19GetLastCommittedURLEv",
    "isLoading": "__ZNK3web15ContentWebState9IsLoadingEv",
    "progress": "__ZNK3web15ContentWebState18GetLoadingProgressEv",
    "nsurl": "__ZN3net13NSURLWithGURLERK4GURL",
    "vtable": "__ZTVN3web15ContentWebStateE",
}
with zipfile.ZipFile(sys.argv[1]) as z:
    data = z.read(next(n for n in z.namelist() if n.endswith("/chrome_framework.framework/chrome_framework")))
offset, base = 32, None
for _ in range(struct.unpack_from("<I", data, 16)[0]):
    command, size = struct.unpack_from("<2I", data, offset)
    if command == 0x19 and data[offset + 8:offset + 24].rstrip(b"\0") == b"__TEXT":
        base = struct.unpack_from("<Q", data, offset + 24)[0]
    elif command == 0x2:
        symbols, count, strings, length = struct.unpack_from("<4I", data, offset + 8)
    elif command == 0x1B:
        build = str(uuid.UUID(bytes=data[offset + 8:offset + 24])).upper()
    offset += size
wanted = {}
for label, name in NAMES.items():
    at = data.find(b"\0" + name.encode() + b"\0", strings, strings + length)
    if at < 0:
        sys.exit(f"{name} is not in this build")
    wanted[at + 1 - strings] = label
found = {}
for index, kind, _, _, value in struct.iter_unpack("<IBBHQ", data[symbols:symbols + count * 16]):
    if index in wanted and kind & 0x0E == 0x0E and not kind & 0xE0:
        found[wanted[index]] = value - base
missing = set(NAMES) - set(found)
if missing:
    sys.exit(f"no address for {missing}")
with open(sys.argv[2], "w") as out:
    json.dump({"uuid": build, "offsets": dict(sorted(found.items()))}, out, indent=2)
print(build, {k: hex(v) for k, v in found.items()})
