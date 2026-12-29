"""Turns a prebuilt Blink app into Socket: adds Socket's library and files, renames it, swaps the icon.
usage: blink-pack.py base.ipa output.ipa files-dir"""
import io, os, plistlib, struct, sys, zipfile
from PIL import Image

base, output, files = sys.argv[1:]
LIBRARY = b"@executable_path/Frameworks/SocketBlink.dylib"


def add_library(data):
    data = bytearray(data)
    magic, _, _, _, count, size = struct.unpack_from("<6I", data, 0)
    assert magic == 0xFEEDFACF, "not a 64-bit Mach-O"
    offset, first_byte = 32, len(data)
    for _ in range(count):
        command, length = struct.unpack_from("<2I", data, offset)
        if command == 0x19:
            for index in range(struct.unpack_from("<I", data, offset + 64)[0]):
                start = struct.unpack_from("<I", data, offset + 72 + index * 80 + 48)[0]
                if start:
                    first_byte = min(first_byte, start)
        offset += length
    length = (24 + len(LIBRARY) + 1 + 7) // 8 * 8
    end = 32 + size
    assert end + length <= first_byte and not any(data[end:end + length]), "no room for a load command"
    command = struct.pack("<6I", 0xC, length, 24, 2, 0x10000, 0x10000) + LIBRARY
    data[end:end + length] = command.ljust(length, b"\0")
    struct.pack_into("<2I", data, 16, count + 1, size + length)
    return bytes(data)


def app_info(data):
    info = plistlib.loads(data)
    info.update(CFBundleDisplayName="Socket", CFBundleName="Socket", CFBundleIdentifier="app.socket.browser",
                NSFaceIDUsageDescription="Unlocks Socket.", UIFileSharingEnabled=True, LSSupportsOpeningDocumentsInPlace=True, UILaunchScreen={})
    info.pop("UILaunchStoryboardName", None)
    for key in [k for k in info if k.startswith("CFBundleIcons")]:
        del info[key]
    info["CFBundleIcons"] = {"CFBundlePrimaryIcon": {"CFBundleIconFiles": ["SocketIcon60x60"]}}
    return plistlib.dumps(info, fmt=plistlib.FMT_BINARY)


with zipfile.ZipFile(base) as source, zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as target:
    root = next(n for n in source.namelist() if n.endswith(".app/Info.plist") and n.count("/") == 2)[:-len("Info.plist")]
    executable = root + plistlib.loads(source.read(root + "Info.plist"))["CFBundleExecutable"]
    added = {root + "Frameworks/SocketBlink.dylib": (os.path.join(files, "SocketBlink.dylib"), 0o100755),
             **{root + name: (os.path.join(files, name), 0o100644) for name in ("mobile.html", "host.js", "blocked.txt", "autoplay.js", "cookies.js", "engine.json")}}
    for entry in source.infolist():
        if entry.filename in added:
            continue
        data = source.read(entry)
        if entry.filename == root + "Info.plist":
            data = app_info(data)
        elif entry.filename == executable:
            data = add_library(data)
        elif entry.filename.startswith(root) and entry.filename.endswith(".lproj/InfoPlist.strings"):
            strings = plistlib.loads(data)
            strings.pop("CFBundleDisplayName", None)
            strings.pop("CFBundleName", None)
            strings.pop("NSFaceIDUsageDescription", None)
            data = plistlib.dumps(strings, fmt=plistlib.FMT_BINARY)
        target.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)

    def add(name, data, mode):
        info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
        info.create_system, info.external_attr, info.compress_type = 3, mode << 16, zipfile.ZIP_DEFLATED
        target.writestr(info, data)

    for name, (path, mode) in added.items():
        with open(path, "rb") as handle:
            add(name, handle.read(), mode)
    icon = Image.open(os.path.join(files, "icon.png")).convert("RGB")
    for suffix, side in (("@2x", 120), ("@3x", 180)):
        png = io.BytesIO()
        icon.resize((side, side), Image.LANCZOS).save(png, "PNG")
        add(f"{root}SocketIcon60x60{suffix}.png", png.getvalue(), 0o100644)
print("packed", output)
