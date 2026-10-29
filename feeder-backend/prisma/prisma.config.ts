import 'dotenv/config';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is not set');
}

export default {
  schema: 'prisma/schema.prisma',
  datasource: {
    url: databaseUrl,
  },
};