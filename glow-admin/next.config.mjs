/** @type {import('next').NextConfig} */
const nextConfig = {
    output: "standalone",
    images: {
        remotePatterns: [
            {
                protocol: "https",
                hostname: "**",
                pathname: "/**",
            },
        ],
    },
    webpack: (config) => {
        // unzipper (inside exceljs) has an optional S3 reader we never use
        config.resolve.alias = { ...config.resolve.alias, "@aws-sdk/client-s3": false };
        return config;
    },
};

export default nextConfig;
