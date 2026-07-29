# Quibble Dockerfile — mirrors the Class-6 (mini-hi) teaching pattern.

# Lightweight base image.
FROM alpine

# Install Node.js and npm.
RUN apk add --no-cache nodejs npm

# Set the working directory inside the container.
WORKDIR /src

# Copy package files first so Docker can cache the dependency install layer.
COPY package*.json ./

# Install production dependencies.
RUN npm install

# Copy the rest of the application code.
COPY . .

# The API listens on port 3000.
EXPOSE 3000

# Start the server.
CMD ["node", "app.js"]
