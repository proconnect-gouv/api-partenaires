import { type Email } from "#src/api/email";

export type ActingUser = {
  readonly auth: "token";
  readonly client_id: string;
  readonly email: Email;
  readonly sub: string;
};

export function token_acting_user({
  client_id,
  email,
  sub,
}: {
  client_id: string;
  email: Email;
  sub: string;
}): ActingUser {
  return { auth: "token", client_id, email, sub };
}

export function acting_user_log_fields(acting_user: ActingUser) {
  return {
    auth: acting_user.auth,
    by: acting_user.email,
    client_id: acting_user.client_id,
    sub: acting_user.sub,
  };
}
