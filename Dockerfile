FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs ./
EXPOSE 10000
CMD ["node", "server.mjs"]
