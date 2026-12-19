#!/usr/bin/env bash
set -euo pipefail
project=$1
actor=$2
digest=$3
release_image=$4
DOCKER_CONFIG=$(mktemp -d)
export DOCKER_CONFIG
trap 'rm -rf -- "$DOCKER_CONFIG"' EXIT
docker login ghcr.io -u "$actor" --password-stdin

for attempt in 1 2 3; do
  if VPSCOPE_IMAGE="$digest" docker compose -p "$project" --env-file .env --env-file image.env pull 2>&1 | tee "$DOCKER_CONFIG/pull.log"; then
    docker image tag "$digest" "$release_image"
    exit 0
  else
    status=$?
  fi
  if (( attempt == 3 )) || ! grep -Fq 'lease does not exist' "$DOCKER_CONFIG/pull.log"; then
    exit "$status"
  fi
  delay=$((attempt * 10))
  echo "Docker lost the pull lease. Retrying in ${delay}s..." >&2
  sleep "$delay"
done
