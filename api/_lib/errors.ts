/** An error the handler turns into a JSON response with this status. */
export class ScanError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ScanError'
    this.status = status
    this.code = code
  }
}
