"""Marks every program in an unpacked app as built for the simulator, so the phone build can be tried there.
usage: blink-to-sim.py Some.app"""
import os, struct, sys

for folder, _, names in os.walk(sys.argv[1]):
    for name in names:
        path = os.path.join(folder, name)
        with open(path, "r+b") as f:
            head = f.read(32)
            if len(head) < 32 or struct.unpack_from("<I", head)[0] != 0xFEEDFACF:
                continue
            count, size = struct.unpack_from("<2I", head, 16)
            commands, at = bytearray(f.read(size)), 0
            for _ in range(count):
                command, length = struct.unpack_from("<2I", commands, at)
                if command == 0x32 and struct.unpack_from("<I", commands, at + 8)[0] == 2:
                    struct.pack_into("<I", commands, at + 8, 7)
                at += length
            f.seek(32)
            f.write(commands)
            print("simulator:", os.path.relpath(path, sys.argv[1]))
