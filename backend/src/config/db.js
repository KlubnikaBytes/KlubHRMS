import dns from 'dns';
import mongoose from 'mongoose';
import logger from '../utils/logger.js';

let isConnected = false;

export async function connectDatabase(mongoUri) {
  if (mongoose.connection.readyState === 1) {
    isConnected = true;
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);

  mongoose.connection.on('connected', () => {
    isConnected = true;
    logger.info('MongoDB connected');
  });

  mongoose.connection.on('error', (err) => {
    isConnected = false;
    logger.error('MongoDB connection error', { message: err.message });
  });

  mongoose.connection.on('disconnected', () => {
    isConnected = false;
    logger.warn('MongoDB disconnected');
  });

  const connectOptions = {
    serverSelectionTimeoutMS: 15000,
    maxPoolSize: 20,
    minPoolSize: 2,
  };

  try {
    await mongoose.connect(mongoUri, connectOptions);
  } catch (err) {
    // On some Windows/IPv6 networks, Node's c-ares resolver fails SRV lookups with ECONNREFUSED
    if (
      mongoUri.startsWith('mongodb+srv://') &&
      (err.code === 'ECONNREFUSED' || err.code === 'ETIMEOUT' || err.syscall === 'querySrv')
    ) {
      logger.warn('SRV DNS lookup failed with system DNS; retrying with fallback DNS resolvers');
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      await mongoose.connect(mongoUri, connectOptions);
    } else {
      throw err;
    }
  }

  isConnected = mongoose.connection.readyState === 1;
  return mongoose.connection;
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
}

export function getDatabaseHealth() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  const readyState = mongoose.connection.readyState;
  return {
    connected: readyState === 1 && isConnected,
    state: states[readyState] || 'unknown',
  };
}
