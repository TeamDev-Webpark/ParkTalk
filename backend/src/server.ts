import app from "./app.js";
import { checkDeadlines } from "./routes/workspace.routes.js";

const port = Number(process.env.PORT || 5000);
const tick = () => void checkDeadlines().catch(() => console.error("Deadline monitor could not reach the database"));

app.listen(port, () => {
  console.log(`ParkTalk API listening on port ${port}`);
  tick();
});
setInterval(tick, 60_000).unref();
