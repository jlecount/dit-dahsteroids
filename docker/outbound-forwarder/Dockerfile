# Outbound forwarder: the app's only route to Google's signing keys and Resend's emails endpoint.
# The app sits on the internal backend network; this container is on backend and egress.
# The config is copied into the image because Portainer git stacks cannot bind-mount files from the clone.
FROM nginxinc/nginx-unprivileged:1.30.6-alpine
COPY nginx.conf /etc/nginx/nginx.conf
# Runs nginx directly: the image's entrypoint scripts edit files under /etc/nginx, which is read-only here.
ENTRYPOINT ["nginx", "-g", "daemon off;"]
