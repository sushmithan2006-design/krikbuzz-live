FROM node:22-slim
WORKDIR /app
COPY . .
RUN npm run setup && npm run build
CMD ["npm","start"]
