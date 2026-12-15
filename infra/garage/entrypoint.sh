#!/bin/sh
set -eu

mkdir -p /var/lib/garage/meta /var/lib/garage/data
umask 077
for secret in rpc_secret admin_token metrics_token; do
  secret_path="/var/lib/garage/meta/${secret}"
  if [ ! -s "$secret_path" ]; then
    openssl rand -hex 32 > "$secret_path"
  fi
done

cat > /etc/garage.toml <<EOF
metadata_dir = "/var/lib/garage/meta"
data_dir = "/var/lib/garage/data"
db_engine = "sqlite"
replication_factor = 1
rpc_bind_addr = "[::]:3901"
rpc_public_addr = "garage:3901"
rpc_secret = "$(cat /var/lib/garage/meta/rpc_secret)"

[s3_api]
s3_region = "garage"
api_bind_addr = "[::]:3900"
root_domain = ".s3.garage.localhost"

[admin]
api_bind_addr = "[::]:3903"
admin_token = "$(cat /var/lib/garage/meta/admin_token)"
metrics_token = "$(cat /var/lib/garage/meta/metrics_token)"
EOF

export GARAGE_DEFAULT_ACCESS_KEY="$GARAGE_S3_ACCESS_KEY"
export GARAGE_DEFAULT_SECRET_KEY="$GARAGE_S3_SECRET_KEY"
export GARAGE_DEFAULT_BUCKET="$GARAGE_S3_BUCKET"
exec /garage server --single-node --default-bucket
