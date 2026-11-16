export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  sessionId: string;
  companyId: string;
  companyName: string;
  permissions: string[];
  csrfToken: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      requestId?: string;
    }
  }
}
