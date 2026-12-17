# Sentry Relay with its proxy-mode config built in. Portainer git stacks cannot bind-mount files
# from the cloned repo (the daemon resolves the path on the host, where the clone does not exist),
# so the config is copied into the image instead.
FROM getsentry/relay:26.4.0
COPY config.yml /work/.relay/config.yml
