export type UserJwt = {
    user: {
      _id: string,
      username: string
    },
    sid?: string,
    iat: number,
    exp: number
}