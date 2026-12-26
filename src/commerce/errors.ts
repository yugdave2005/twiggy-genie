// Every business-rule failure is a CommerceError. REST maps it to an HTTP status;
// MCP maps it to { code, message, next_step } so a model knows what to do next.
export class CommerceError extends Error {
  constructor(
    public code: string,
    message: string,
    public next_step: string,
    public status = 400,
  ) {
    super(message);
    this.name = "CommerceError";
  }
}
