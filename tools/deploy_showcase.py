"""把 showcase/ 展示站上传到阿里云 ECS 的 /var/www/dsp/showcase/。

用法：
    $env:DSP_PW = "root 密码"; py tools\\deploy_showcase.py 39.103.58.244

只做三件事：建远目录、递归 SFTP 上传、远端自检。
不触碰 /var/www/dsp 下的 index.html 与 game/，也不改 nginx 配置。
"""
from __future__ import annotations

import os
import posixpath
import sys

import paramiko

HOST = sys.argv[1] if len(sys.argv) > 1 else "39.103.58.244"
USER = "root"
PASSWORD = os.environ.get("DSP_PW", "")
LOCAL = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "showcase")
REMOTE = "/var/www/dsp/showcase"


def walk(local_root: str):
    for dirpath, _dirnames, filenames in os.walk(local_root):
        for name in filenames:
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, local_root).replace("\\", "/")
            yield full, rel


def main() -> int:
    if not PASSWORD:
        print("缺少 DSP_PW 环境变量", file=sys.stderr)
        return 2
    if not os.path.isdir(LOCAL):
        print(f"本地目录不存在: {LOCAL}", file=sys.stderr)
        return 2

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    print(f"==> 连接 {USER}@{HOST}")
    client.connect(HOST, port=22, username=USER, password=PASSWORD, timeout=20,
                   allow_agent=False, look_for_keys=False)
    print("已连接")

    dirs = {posixpath.dirname(r) for _, r in walk(LOCAL)}
    cmd = "mkdir -p " + " ".join(posixpath.join(REMOTE, d) for d in sorted(dirs))
    _in, out, err = client.exec_command(cmd)
    out.channel.recv_exit_status()
    print("建目录:", (out.read().decode() + err.read().decode()).strip() or "ok")

    total = 0
    count = 0
    with client.open_sftp() as sftp:
        for full, rel in walk(LOCAL):
            target = posixpath.join(REMOTE, rel)
            sftp.put(full, target)
            total += os.path.getsize(full)
            count += 1
            print(f"  ↑ {rel} ({os.path.getsize(full) // 1024} KB)")
    print(f"上传完成：{count} 个文件 / {total / 1024:.0f} KB")

    checks = [
        ("index", "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/showcase/"),
        ("style", "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/showcase/assets/css/style.css"),
        ("script", "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/showcase/assets/js/main.js"),
        ("img", "curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/showcase/assets/img/hub.png"),
    ]
    print("==> 远端自检")
    for name, c in checks:
        _in, out, _err = client.exec_command(c)
        print(f"  {name}: {out.read().decode().strip()}")

    _in, out, _err = client.exec_command(f"du -sh {REMOTE}; ls {REMOTE}")
    print(out.read().decode())

    client.close()
    print(f"完成：http://{HOST}/showcase/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())