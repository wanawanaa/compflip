#!/usr/bin/env python3
"""Send generic webhook alerts on stack state transitions; run from a systemd timer."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--state-dir', required=True)
    parser.add_argument('--compose-env', required=True)
    parser.add_argument('--compose-file', required=True)
    args = parser.parse_args()
    url = os.environ.get('COMPFLIP_ALERT_WEBHOOK_URL', '')
    parsed = urlsplit(url)
    if not parsed.hostname or parsed.scheme not in ('http', 'https') or (parsed.scheme == 'http' and parsed.hostname not in ('localhost', '127.0.0.1', '::1')):
        print('Webhook must use HTTPS (HTTP is permitted only for local testing).', file=sys.stderr)
        return 2
    os.umask(0o077)
    state_dir = Path(args.state_dir)
    state_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (state_dir / 'lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print('Another monitor check is running.', file=sys.stderr)
            return 2
        check = Path(__file__).with_name('check-stack-health.sh')
        try:
            result = subprocess.run(['sh', str(check), '--env-file', args.compose_env, '-f', args.compose_file], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120, check=False)
            current = 'healthy' if result.returncode == 0 else 'unhealthy'
        except (OSError, subprocess.TimeoutExpired):
            current = 'unhealthy'
        state_file = state_dir / 'state.json'
        try:
            previous = json.loads(state_file.read_text())['status']
            if previous not in ('healthy', 'unhealthy'):
                raise ValueError('invalid status')
        except FileNotFoundError:
            previous = 'healthy'
        except (ValueError, KeyError, TypeError, OSError):
            print('Cannot read monitor state; check state file.', file=sys.stderr)
            return 2
        if current != previous:
            payload = json.dumps({'service': 'compflip', 'status': current}).encode()
            request = Request(url, data=payload, headers={'Content-Type': 'application/json'}, method='POST')
            try:
                with build_opener(NoRedirect()).open(request, timeout=10) as response:
                    if not 200 <= response.status < 300:
                        raise URLError('non-success response')
            except (OSError, URLError, ValueError):
                # Do not log exceptions: they may contain the webhook URL or credentials.
                print('Alert delivery failed; retrying on the next run.', file=sys.stderr)
                return 2
        if current != previous or not state_file.exists():
            fd, name = tempfile.mkstemp(prefix='.state-', dir=state_dir)
            try:
                with os.fdopen(fd, 'w') as stream:
                    json.dump({'status': current}, stream)
                os.replace(name, state_file)
            finally:
                if os.path.exists(name):
                    os.unlink(name)
        return 0 if current == 'healthy' else 1


if __name__ == '__main__':
    sys.exit(main())
