FROM dxflrs/garage:v2.6.0 AS garage

FROM alpine:3.22
RUN apk add --no-cache openssl
COPY --from=garage /garage /garage
COPY entrypoint.sh /opt/garage/entrypoint.sh
ENTRYPOINT ["/bin/sh", "/opt/garage/entrypoint.sh"]
