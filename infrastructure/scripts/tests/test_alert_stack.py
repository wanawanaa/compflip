import http.server
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'alert-stack.py'


class Receiver(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        length = int(self.headers['Content-Length'])
        self.server.messages.append(json.loads(self.rfile.read(length)))
        self.send_response(self.server.response_status)
        self.end_headers()

    def log_message(self, *_):
        pass


class AlertTests(unittest.TestCase):
    def test_transitions_and_retry(self):
        server = http.server.HTTPServer(('127.0.0.1', 0), Receiver)
        server.messages = []
        server.response_status = 200
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            docker = path / 'docker'
            docker.write_text('''#!/bin/sh
case "$1" in
  compose) for last; do :; done; printf '%s\\n' "$last" ;;
  inspect) if [ "$TEST_HEALTH" = bad ]; then echo 'running unhealthy'; else echo 'running healthy'; fi ;;
  exec) exit 0 ;;
  *) exit 2 ;;
esac
''')
            docker.chmod(0o755)
            env = dict(os.environ, PATH=tmp + os.pathsep + os.environ['PATH'], COMPFLIP_ALERT_WEBHOOK_URL=f'http://127.0.0.1:{server.server_port}/alert')

            def run(health):
                result = subprocess.run(['python3', str(SCRIPT), '--state-dir', str(path / 'state'), '--compose-env', '/unused', '--compose-file', '/unused'], env=dict(env, TEST_HEALTH=health), capture_output=True, text=True)
                return result.returncode

            self.assertEqual(run('good'), 0)
            self.assertEqual(server.messages, [])
            server.response_status = 503
            self.assertEqual(run('bad'), 2)
            server.response_status = 200
            self.assertEqual(run('bad'), 1)
            self.assertEqual(run('bad'), 1)
            self.assertEqual(run('good'), 0)
            self.assertEqual(run('good'), 0)
            self.assertEqual([x['status'] for x in server.messages], ['unhealthy', 'unhealthy', 'healthy'])


if __name__ == '__main__':
    unittest.main()
