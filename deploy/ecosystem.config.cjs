module.exports = {
  apps: [
    {
      name: 'klubhrms',
      cwd: __dirname + '/../backend',
      script: 'src/server.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '750M',
      env: {
        NODE_ENV: 'production',
        SERVE_FRONTEND: 'true',
        PORT: '5055',
      },
    },
  ],
};
