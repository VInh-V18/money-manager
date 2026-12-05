/**
 * Doc response Server-Sent Events tu fetch(). Goi onData(jsonString) cho moi dong "data:".
 */
export const readSseStream = async (response, onData) => {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  // 1 su kien SSE ket thuc: noi cac dong "data:" lai va chuyen cho onData
  const flushEvent = (rawEvent) => {
    const data = rawEvent
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (data) onData(data);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.search(/\r?\n\r?\n/)) !== -1) {
      const rawEvent = buffer.slice(0, idx);
      buffer = buffer.slice(idx).replace(/^\r?\n\r?\n/, "");
      flushEvent(rawEvent);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) flushEvent(buffer);
};
