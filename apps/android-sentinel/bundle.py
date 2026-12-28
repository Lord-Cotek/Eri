#!/usr/bin/env python3
"""Packs what build.sh made into an Android App Bundle for Google Play.

    bundle.py <base in aapt2's protobuf form> <classes.dex> <folder with one folder per ABI> <out.aab>

Google's own packer, bundletool, could not be fetched where this was written. A
bundle is a zip with a fixed layout and two small protobuf messages, written out
by hand below from its published .proto files (config.proto, files.proto,
targeting.proto). Play checks the result when it is uploaded.
"""
import os, sys, zipfile

BUNDLETOOL = b"1.18.1"  # whose rules Play should pack the phone's APK by
ABI = {"armeabi-v7a": 2, "arm64-v8a": 3, "x86_64": 5}


def field(number, value):
    """One protobuf field: a number, or bytes with their length in front."""
    def varint(n):
        out = b""
        while n > 127:
            out, n = out + bytes([n & 127 | 128]), n >> 7
        return out + bytes([n])
    if isinstance(value, int):
        return varint(number << 3) + varint(value)
    return varint(number << 3 | 2) + varint(len(value)) + value


base, dex, libs, out = sys.argv[1:]
abis = sorted(os.listdir(libs))
# BundleConfig: bundletool.version, and optimizations.uncompress_native_libraries left
# at "no", because the manifest asks for the libraries to be unpacked at install.
config = field(1, field(2, BUNDLETOOL)) + field(2, field(2, b""))
# NativeLibraries: each folder, and the processor it is for.
native = b"".join(field(1, field(1, f"lib/{abi}".encode()) + field(2, field(1, field(1, ABI[abi])))) for abi in abis)

with zipfile.ZipFile(base) as made, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as bundle:
    def put(name, data):
        entry = zipfile.ZipInfo(name, (1981, 1, 1, 1, 1, 2))
        entry.compress_type = zipfile.ZIP_DEFLATED
        bundle.writestr(entry, data)
    put("BundleConfig.pb", config)
    put("base/native.pb", native)
    put("base/dex/classes.dex", open(dex, "rb").read())
    for name in made.namelist():
        put("base/manifest/AndroidManifest.xml" if name == "AndroidManifest.xml" else "base/" + name, made.read(name))
    for abi in abis:
        for lib in sorted(os.listdir(os.path.join(libs, abi))):
            put(f"base/lib/{abi}/{lib}", open(os.path.join(libs, abi, lib), "rb").read())
