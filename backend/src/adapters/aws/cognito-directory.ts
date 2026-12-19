/**
 * The Cognito directory: approval puts the user in their role's group and sets
 * custom:orgId, so the next ID token they get carries both (AGENTS.md rule 11).
 *
 * Both calls are idempotent in Cognito (adding a user to a group they are
 * already in succeeds; setting an attribute to its value succeeds), so a
 * retried approval simply runs them again.
 *
 * The Lambda role may call only these two actions, on this pool only
 * (template.yaml, Sid CognitoRoleGrant).
 */

import {
  AdminAddUserToGroupCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type { Directory, RoleGrant } from '../../ports/directory.js';

/** The slice of the SDK client this adapter uses, so tests can fake it. */
export interface CognitoClientLike {
  send(command: AdminAddUserToGroupCommand | AdminUpdateUserAttributesCommand): Promise<unknown>;
}

export interface CognitoDirectoryOptions {
  userPoolId: string;
  region?: string;
  /** Injected in tests; production builds one from the Lambda role. */
  client?: CognitoClientLike;
}

export class CognitoDirectory implements Directory {
  private readonly client: CognitoClientLike;

  constructor(private readonly opts: CognitoDirectoryOptions) {
    this.client =
      opts.client ??
      new CognitoIdentityProviderClient(opts.region ? { region: opts.region } : {});
  }

  async grantRole(grant: RoleGrant): Promise<void> {
    // The org first: a user who is in a group but has no org yet would get a
    // token that names a role with nothing to act for.
    await this.client.send(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: this.opts.userPoolId,
        Username: grant.loginName,
        UserAttributes: [{ Name: 'custom:orgId', Value: grant.orgId ?? '' }],
      }),
    );
    await this.client.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: this.opts.userPoolId,
        Username: grant.loginName,
        GroupName: grant.role,
      }),
    );
  }
}

export function makeCognitoDirectory(opts: CognitoDirectoryOptions): CognitoDirectory {
  return new CognitoDirectory(opts);
}
