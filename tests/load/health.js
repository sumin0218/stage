import http from "k6/http";
import { check, sleep } from "k6";

export const options = { vus: 2, duration: "10s", thresholds: { checks: ["rate==1"] } };
export default function () {
  const response = http.get("http://127.0.0.1:8080/actuator/health");
  check(response, { ready: (r) => r.status === 200 && r.json("status") === "UP" });
  sleep(1);
}
