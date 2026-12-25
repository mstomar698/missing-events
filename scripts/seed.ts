// Creates the built-in sources and apps.  Run: npm run seed
import { connect } from "../lib/db.ts";
import { ensureDemo } from "../lib/demo.ts";

const url = process.env.APP_URL;
if (!url) throw new Error("Set APP_URL to the address the app runs at.");
const sql = connect(undefined, 1);
try {
  await ensureDemo(sql, url);
  console.log("demo sources and apps are ready");
} finally {
  await sql.end();
}
