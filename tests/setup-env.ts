import "dotenv/config";

// Integration tests use a dedicated database so development seed data is safe.
if (process.env.TEST_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

process.env.AUTH_SECRET ??=
  "test-only-auth-secret-with-more-than-32-characters";
