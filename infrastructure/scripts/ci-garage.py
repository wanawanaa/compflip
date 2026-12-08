"""Initialize a disposable CI Garage and test authenticated object I/O.

This must never run against an existing development or production volume.
"""

import os
import subprocess
import sys
import time

if os.environ.get("COMPOSE_PROJECT_NAME") != "compflip-ci":
    sys.exit("Refusing to modify Garage outside the disposable compflip-ci project")

compose = ["docker", "compose", "-f", "docker-compose.dev.yml"]


def run(args, *, env=None):
    result = subprocess.run(compose + args, env=env, text=True, capture_output=True)
    if result.returncode:
        # Output can contain an access key: do not copy it to CI logs.
        raise RuntimeError(f"Docker Compose command failed: {args[:2]}")
    return result.stdout


def garage(*args):
    return run(["exec", "-T", "garage", "/garage", *args])


node_id = garage("node", "id").splitlines()[0].split("@", 1)[0]
garage("layout", "assign", "-z", "dc1", "-c", "1G", node_id)
garage("layout", "apply", "--version", "1")
garage("bucket", "create", "compflip")
fields = dict(line.split(":", 1) for line in garage("key", "create", "ci-probe").splitlines() if ":" in line)
key_id = fields["Key ID"].strip()
secret = fields["Secret key"].strip()
garage("bucket", "allow", "--read", "--write", "compflip", "--key", "ci-probe")
env = os.environ.copy()
env.update(S3_ACCESS_KEY_ID=key_id, S3_SECRET_ACCESS_KEY=secret, S3_BUCKET="compflip")
run(["up", "-d", "--no-deps", "--no-build", "worker"], env=env)

for _ in range(30):
    probe = subprocess.run(compose + ["exec", "-T", "worker", "node", "-e",
        "fetch('http://127.0.0.1:3000/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if probe.returncode == 0:
        break
    time.sleep(2)
else:
    sys.exit("Worker did not become ready with the disposable Garage bucket")

run(["exec", "-T", "-w", "/app/workers/import-worker", "worker", "node", "-e", """
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const client = new S3Client({ endpoint: process.env.S3_ENDPOINT, region: process.env.S3_REGION,
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY },
  forcePathStyle: true });
const params = { Bucket: process.env.S3_BUCKET, Key: 'ci-probe' };
(async () => {
  try {
    await client.send(new PutObjectCommand({ ...params, Body: 'compflip-ci-probe' }));
    const object = await client.send(new GetObjectCommand(params));
    if (await object.Body.transformToString() !== 'compflip-ci-probe') throw Error('Object content mismatch');
  } finally {
    await client.send(new DeleteObjectCommand(params));
    client.destroy();
  }
})().catch(() => { process.exitCode = 1; });
"""])
print("Garage authenticated readiness and object write/read/delete passed")
