# Sourced by the deploy workflow. Needs an SSH host alias "cpanel" (configured by the workflow).
#   upload_dir  <local dir> <remote dir>   replaces the remote directory with the local one
#   upload_file <local file> <remote file>

upload_dir() {
  local src="$1" dest="$2"
  if ssh cpanel 'command -v rsync >/dev/null 2>&1'; then
    rsync -az --delete "$src/" "cpanel:$dest/"
  else
    echo "rsync is not installed on the server; sending a tar archive over SSH instead"
    ssh cpanel "rm -rf '$dest' && mkdir -p '$dest'"
    tar -C "$src" -czf - . | ssh cpanel "tar -xzf - -C '$dest'"
  fi
}

upload_file() {
  ssh cpanel "cat > '$2'" < "$1"
}
