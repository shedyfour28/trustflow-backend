import { ObjectType, Field, ID, registerEnumType } from '@nestjs/graphql';

export enum UserTypeGraphQLEnum {
  FREELANCER = 'freelancer',
  CLIENT = 'client',
  BOTH = 'both',
}

export enum UserStatusGraphQLEnum {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
}

registerEnumType(UserTypeGraphQLEnum, {
  name: 'UserType',
  description: 'Type of user on the platform',
});

registerEnumType(UserStatusGraphQLEnum, {
  name: 'UserStatus',
  description: 'Account status of the user',
});

@ObjectType('UserProfile')
export class UserProfileType {
  @Field(() => ID)
  id!: string;

  @Field()
  walletAddress!: string;

  @Field()
  name!: string;

  @Field({ nullable: true })
  bio?: string;

  @Field()
  userType!: string;

  @Field({ nullable: true })
  avatarUrl?: string;

  // No `email` field: this type has no notion of which caller is asking (unlike the REST
  // mapper's `toProfileForViewer`), so any field here is visible to every GraphQL caller
  // regardless of ownership — see #898.

  @Field()
  rating!: number;

  @Field()
  ratingCount!: number;

  @Field()
  completedJobs!: number;

  @Field()
  status!: string;

  @Field(() => [String], { nullable: true })
  skills?: string[];

  @Field({ nullable: true })
  totalEarned?: string;

  @Field({ nullable: true })
  totalSpent?: string;

  @Field()
  isVerified!: boolean;

  @Field()
  createdAt!: string;

  @Field()
  updatedAt!: string;

  @Field({ nullable: true })
  lastActiveAt?: string;
}
