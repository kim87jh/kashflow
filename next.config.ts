import type { NextConfig } from 'next';
const config: NextConfig = {poweredByHeader: false, logging:false, allowedDevOrigins:['127.0.0.1','localhost'],distDir:process.env.NODE_ENV==='development'?'.next-dev':'.next'};
export default config;
