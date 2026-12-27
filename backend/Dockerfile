# Backend Dockerfile
FROM node:18-alpine

# REQ-PLT-006: pg_dump for daily backups
RUN apk add --no-cache postgresql-client

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy application files
COPY . .

# Expose port
EXPOSE 5000

# Start application
CMD ["node", "server.js"]
