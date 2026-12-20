"""Bring the address books up to date now (sftpgo-hooks/directory.py, which the Admin
service also runs every few minutes).
Usage: python3 -I scripts/sync-directory.py   (reads nothing; the stack must be up)"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.exit(subprocess.run(["docker", "compose", "exec", "-T", "admin-service", "python3", "/app/directory.py"],
                        cwd=os.path.join(HERE, "..")).returncode)
