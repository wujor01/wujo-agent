/** Lỗi có mã HTTP: http.js trả đúng mã và lời nhắn này cho app. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
