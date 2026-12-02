#!/usr/bin/env python3
"""Real-process checks for the box net-lock wrapper (scripts/lib/net-lock.sh).

The wrapper must pass through when PMO_NET_LOCK is unset (lone-machine no-op),
exclude between an exclusive and a shared holder (that exclusion is what keeps
Docker's veth churn out of a Playwright phase), and admit concurrent shared
holders (two slots' e2e phases overlap freely). Temp lock paths only.

The exclusion tests need flock(1), which macOS does not ship — there they are
skipped, and CI's Linux runner (and the box) proves them; the Mac instead proves
the no-flock pass-through, which is exactly its production behavior.

Run with: python3 -m unittest discover -s scripts/tests -v
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[2]
NET_LOCK = REPO_ROOT / "scripts" / "lib" / "net-lock.sh"
HAS_FLOCK = shutil.which("flock") is not None


def fcntl_holder(lock_path: Path) -> subprocess.Popen[bytes]:
    """Hold a real LOCK_EX via python fcntl (portable) until stdin closes."""
    code = (
        "import fcntl,sys\n"
        "f=open(sys.argv[1],'a')\n"
        "fcntl.flock(f, fcntl.LOCK_EX)\n"
        "print('READY', flush=True)\n"
        "sys.stdin.readline()\n"
    )
    process = subprocess.Popen(
        [sys.executable, "-u", "-c", code, str(lock_path)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    assert process.stdout is not None
    ready = process.stdout.readline()
    if ready != b"READY\n":
        process.kill()
        _, stderr = process.communicate()
        raise AssertionError(f"fcntl holder failed to acquire: {ready!r} {stderr!r}")
    return process


def wrapper_holder(lock_path: Path, mode: str) -> subprocess.Popen[bytes]:
    """Acquire a real flock THROUGH the wrapper (the code under test) and hold."""
    # The child prints READY only after `flock -<mode>` has granted the lock.
    process = subprocess.Popen(
        [str(NET_LOCK), mode, sys.executable, "-u", "-c",
         "print('READY', flush=True); import sys; sys.stdin.readline()"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        env={**os.environ, "PMO_NET_LOCK": str(lock_path)},
    )
    assert process.stdout is not None
    ready = process.stdout.readline()
    if ready != b"READY\n":
        process.kill()
        _, stderr = process.communicate()
        raise AssertionError(f"{mode} holder failed to acquire: {ready!r} {stderr!r}")
    return process


def release(process: subprocess.Popen[bytes]) -> None:
    if process.stdin and not process.stdin.closed:
        try:
            process.stdin.write(b"release\n")
            process.stdin.flush()
        except BrokenPipeError:
            pass
    try:
        process.communicate(timeout=5)
    except subprocess.TimeoutExpired:
        process.kill()
        process.communicate(timeout=5)


class TestNetLock(unittest.TestCase):
    def test_passthrough_without_lock_path(self):
        """No PMO_NET_LOCK → plain exec, even with a writer already holding that file."""
        with tempfile.TemporaryDirectory() as tmp:
            lock_path = Path(tmp) / "net.lock"
            writer = fcntl_holder(lock_path)
            try:
                env = {k: v for k, v in os.environ.items() if k != "PMO_NET_LOCK"}
                started = time.time()
                done = subprocess.run(
                    [str(NET_LOCK), "x", "echo", "passthrough"],
                    capture_output=True, timeout=10, env=env,
                )
                # If the wrapper tried to take the exclusive lock it would hang on the
                # writer above; finishing fast proves the unset path never locks.
                self.assertLess(time.time() - started, 5)
            finally:
                release(writer)
            self.assertEqual(done.returncode, 0)
            self.assertEqual(done.stdout, b"passthrough\n")

    @unittest.skipIf(HAS_FLOCK, "this machine HAS flock(1); the no-flock pass-through is not its behavior")
    def test_passthrough_without_flock_binary(self):
        """PMO_NET_LOCK set but no flock(1) (macOS) → still plain exec (never locks)."""
        self.assertIsNone(shutil.which("flock"))
        with tempfile.TemporaryDirectory() as tmp:
            lock_path = Path(tmp) / "net.lock"
            writer = fcntl_holder(lock_path)
            try:
                started = time.time()
                done = subprocess.run(
                    [str(NET_LOCK), "x", "echo", "passthrough"],
                    capture_output=True, timeout=10,
                    env={**os.environ, "PMO_NET_LOCK": str(lock_path)},
                )
                self.assertLess(time.time() - started, 5)
            finally:
                release(writer)
            self.assertEqual(done.returncode, 0)
            self.assertEqual(done.stdout, b"passthrough\n")

    @unittest.skipUnless(HAS_FLOCK, "flock(1) not on this machine (macOS)")
    def test_exclusive_excludes_shared(self):
        """A shared waiter blocks while a writer holds, and proceeds once it releases."""
        with tempfile.TemporaryDirectory() as tmp:
            lock_path = Path(tmp) / "net.lock"
            writer = wrapper_holder(lock_path, "x")
            try:
                reader = subprocess.Popen(
                    [str(NET_LOCK), "s", "echo", "shared-ran"],
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    env={**os.environ, "PMO_NET_LOCK": str(lock_path)},
                )
                # Still blocked ~1s in: exclusion is live.
                time.sleep(1.0)
                self.assertIsNone(reader.poll(), "shared holder ran while an exclusive hold was live")
            finally:
                release(writer)
            out, err = reader.communicate(timeout=10)
            self.assertEqual(reader.returncode, 0, err)
            self.assertEqual(out, b"shared-ran\n")

    @unittest.skipUnless(HAS_FLOCK, "flock(1) not on this machine (macOS)")
    def test_shared_admits_shared(self):
        """Two shared holders run concurrently (two slots' e2e phases never serialize)."""
        with tempfile.TemporaryDirectory() as tmp:
            lock_path = Path(tmp) / "net.lock"
            first = wrapper_holder(lock_path, "s")
            try:
                second = wrapper_holder(lock_path, "s")
                release(second)
            finally:
                release(first)

    def test_bad_mode_is_misuse(self):
        done = subprocess.run([str(NET_LOCK), "z", "true"], capture_output=True, timeout=10)
        self.assertEqual(done.returncode, 2)

    def test_no_command_is_misuse(self):
        done = subprocess.run([str(NET_LOCK), "x"], capture_output=True, timeout=10)
        self.assertEqual(done.returncode, 2)


if __name__ == "__main__":
    unittest.main()
