#!/bin/sh
# Healthy only while the last successful backup is under 26 hours old (AC10).
set -u
. "$(dirname "$0")/lib.sh"

succeeded_within $((26 * 3600))
