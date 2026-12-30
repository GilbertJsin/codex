FROM node:18

WORKDIR /app

COPY package*.json ./

RUN yarn install --frozen-lockfile

COPY . .

# The access token signing keys (docs/adr/0002). Mount a named volume here so they survive rebuilds.
ENV KEYS_DIR=/keys
VOLUME /keys

# The Campaigns' maps. Mount a named volume here too, or a rebuild loses them.
ENV MAPS_DIR=/maps
VOLUME /maps

CMD yarn run-prod