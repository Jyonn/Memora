import { friendenEndpoints, verifyFriendenRegistration } from "../src/frienden.js";

const [origin,clientId,...extra] = process.argv.slice(2);
if (!origin || !clientId || extra.length) throw new Error("Usage: npm run check:frienden -- https://memora.example.org CLIENT_ID");
try {
  console.log(JSON.stringify(await verifyFriendenRegistration({...friendenEndpoints,clientId},origin)));
} catch (error) {
  console.error("Frienden check failed:",error.message);
  process.exitCode = 1;
}
