#!/usr/bin/env python3
"""Build a signed APK using only JDK 17+ and the official Android SDK 35."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import secrets
import shutil
import subprocess
import zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
manifest = ET.parse(ROOT / 'app/src/main/AndroidManifest.xml').getroot()
android_ns = '{http://schemas.android.com/apk/res/android}'
version = manifest.attrib[android_ns + 'versionName']
version_code = int(manifest.attrib[android_ns + 'versionCode'])
parser = argparse.ArgumentParser()
parser.add_argument('--sdk', required=True, type=Path, help='Android SDK containing platform 35 and build-tools 35.0.0')
args = parser.parse_args()
sdk = args.sdk.resolve()
tools = sdk / 'build-tools/35.0.0'
android = sdk / 'platforms/android-35/android.jar'
build = ROOT / 'build'
output = ROOT / 'dist'
if build.exists():
    shutil.rmtree(build)
for part in ('generated', 'classes', 'dex'):
    (build / part).mkdir(parents=True, exist_ok=True)
output.mkdir(exist_ok=True)

def run(command, **kwargs):
    subprocess.run([str(value) for value in command], check=True, cwd=ROOT, **kwargs)

run([tools / 'aapt2', 'compile', '--dir', ROOT / 'app/src/main/res', '-o', build / 'resources.zip'])
run([tools / 'aapt2', 'link', '-o', build / 'unsigned.apk', '-I', android,
     '--manifest', ROOT / 'app/src/main/AndroidManifest.xml', '--java', build / 'generated',
     '--min-sdk-version', '26', '--target-sdk-version', '35', build / 'resources.zip'])
sources = sorted((ROOT / 'app/src/main/java').rglob('*.java')) + sorted((build / 'generated').rglob('*.java'))
bootclasspath = str(android) + os.pathsep + str(tools / 'core-lambda-stubs.jar')
run(['java', '-m', 'jdk.compiler/com.sun.tools.javac.Main', '-encoding', 'UTF-8',
     '-source', '8', '-target', '8', '-bootclasspath', bootclasspath, '-classpath', bootclasspath,
     '-d', build / 'classes', *sources])
classes = sorted((build / 'classes').rglob('*.class'))
run(['java', '-cp', tools / 'lib/d8.jar', 'com.android.tools.r8.D8', '--release',
     '--min-api', '26', '--lib', android, '--output', build / 'dex', *classes])
with zipfile.ZipFile(build / 'unsigned.apk', 'a', compression=zipfile.ZIP_DEFLATED) as apk:
    for dex in sorted((build / 'dex').glob('*.dex')):
        apk.write(dex, dex.name)
run([tools / 'zipalign', '-P', '16', '-f', '4', build / 'unsigned.apk', build / 'aligned.apk'])

signing = ROOT / 'signing'
signing.mkdir(mode=0o700, exist_ok=True)
password_file = signing / 'password.txt'
if not password_file.exists():
    password_file.write_text(secrets.token_urlsafe(32), encoding='utf8')
    password_file.chmod(0o600)
password = password_file.read_text(encoding='utf8').strip()
env = dict(os.environ, APK_SIGN_PASSWORD=password)
keystore = signing / 'release.p12'
if not keystore.exists():
    run(['keytool', '-genkeypair', '-alias', 'rozklad', '-keyalg', 'RSA', '-keysize', '3072',
         '-validity', '10000', '-dname', 'CN=Rozklad 143(7), O=Rozklad, C=UA',
         '-storetype', 'PKCS12', '-keystore', keystore,
         '-storepass:env', 'APK_SIGN_PASSWORD', '-keypass:env', 'APK_SIGN_PASSWORD'], env=env)
    keystore.chmod(0o600)
result = output / f'rozklad-1437-v{version}.apk'
run(['java', '-jar', tools / 'lib/apksigner.jar', 'sign', '--ks', keystore,
     '--ks-key-alias', 'rozklad', '--ks-pass', 'env:APK_SIGN_PASSWORD', '--key-pass', 'env:APK_SIGN_PASSWORD',
     '--v1-signing-enabled', 'false', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true',
     '--v4-signing-enabled', 'false', '--out', result, build / 'aligned.apk'], env=env)
run(['java', '-jar', tools / 'lib/apksigner.jar', 'verify', '--verbose', '--print-certs', result])
run([tools / 'zipalign', '-c', '-P', '16', '4', result])
run([tools / 'aapt2', 'dump', 'badging', result])
metadata = {'file': result.name, 'size': result.stat().st_size,
            'sha256': hashlib.sha256(result.read_bytes()).hexdigest(),
            'package': 'ua.rozklad.group1437', 'version': version, 'versionCode': version_code, 'minAndroid': '8.0',
            'widgets': ['Розклад занять', 'Світло · Черга 4'],
            'site': 'https://rozklad-143-7.eok8177.chatgpt.site/'}
(output / 'build-info.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(metadata, ensure_ascii=False))
