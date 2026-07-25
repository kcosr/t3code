import { describe, expect, it } from "vite-plus/test";

import { NetworkAuthorizationProtocolForTesting } from "./NetworkAuthorization.ts";

const { parseRequest, requestOrigin, responseFrame } = NetworkAuthorizationProtocolForTesting;

function requestFrame(body: Record<string, unknown>): Buffer {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  const header = Buffer.alloc(10);
  header.write("AWAP", 0, "ascii");
  header[4] = 1;
  header[5] = 1;
  header.writeUInt32BE(payload.length, 6);
  return Buffer.concat([header, payload]);
}

describe("network authorization protocol", () => {
  it("decodes an AWAP request and normalizes its origin", () => {
    const request = parseRequest(
      requestFrame({
        id: "wire-1",
        type: "request",
        requestId: "proxy-request-1",
        ruleId: "confirm-network",
        invocation: "decision_only",
        url: "https://Example.com/some/path?value=1",
        method: "GET",
      }),
    );

    expect(request).toEqual({
      id: "wire-1",
      type: "request",
      requestId: "proxy-request-1",
      ruleId: "confirm-network",
      invocation: "decision_only",
      url: "https://Example.com/some/path?value=1",
      method: "GET",
    });
    expect(requestOrigin(request)).toBe("https://example.com:443");
  });

  it("encodes an AWAP decision response", () => {
    const frame = responseFrame("wire-1", "allow");

    expect(frame.subarray(0, 4).toString("ascii")).toBe("AWAP");
    expect(frame[4]).toBe(1);
    expect(frame[5]).toBe(2);
    expect(frame.readUInt32BE(6)).toBe(frame.length - 10);
    expect(JSON.parse(frame.subarray(10).toString("utf8"))).toEqual({
      id: "wire-1",
      type: "response",
      decision: "allow",
    });
  });

  it("rejects invalid frame metadata and non-HTTP URLs", () => {
    expect(() => parseRequest(Buffer.from("not-awap"))).toThrow(
      "Invalid authorization frame header.",
    );
    expect(() =>
      parseRequest(
        requestFrame({
          id: "wire-2",
          type: "request",
          requestId: "proxy-request-2",
          ruleId: "confirm-network",
          invocation: "effects_allowed",
          url: "file:///etc/passwd",
          method: "GET",
        }),
      ),
    ).toThrow("Authorization URL must use HTTP or HTTPS.");
  });
});
