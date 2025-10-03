export class AuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

export class UserAlreadyRegisteredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserAlreadyRegisteredError';
  }
}

export class UserNotRegisteredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserNotRegisteredError';
  }
}
