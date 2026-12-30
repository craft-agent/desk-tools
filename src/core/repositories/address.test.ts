import { describe, expect, test } from "bun:test"
import { addressText, fits, MAX_ADDRESS_CHARACTERS, repositoryAddress } from "./address"

const SHOP = "github.com/acme/shop"

const textOf = (given: string) => {
  const address = repositoryAddress(given)
  return address && addressText(address)
}

describe("an address", () => {
  test.each<[string, string]>([
    [SHOP, SHOP],
    ["https://github.com/acme/shop.git", SHOP],
    ["http://github.com/acme/shop/", SHOP],
    ["ssh://git@github.com:22/acme/shop", SHOP],
    ["git://github.com/acme/shop.git", SHOP],
    ["git+ssh://git@github.com/acme/shop.git", SHOP],
    ["ssh+git://git@github.com/acme/shop.git", SHOP],
    ["ftp://github.com/acme/shop.git", SHOP],
    ["ftps://github.com/acme/shop.git", SHOP],
    ["HTTPS://GitHub.COM/acme/shop", SHOP],
    ["git@github.com:acme/shop.git", SHOP],
    ["github.com:acme/shop", SHOP],
    ["git@github.com:/acme/shop.git/", SHOP],
    ["git@github.com/acme/shop", SHOP],
    ["//github.com/acme/shop", "undefined"],
    ["github.com/acme/shop/", SHOP],
    ["github.com/acme/shop.git/", SHOP],
    ["github.com/acme/shop/.git", SHOP],
    ["github.com/acme/shop.GIT", SHOP],
    ["github.com/acme/shop.git.git", SHOP],
    ["github.com/acme/shop.git/.git", SHOP],
    ["github-work:acme/shop", "github-work/acme/shop"],
    ["github-work/acme/shop", "github-work/acme/shop"],
    ["https://github.com/acme/shop/pull/12?w=1#top", `${SHOP}/pull/12`],
    ["https://github.com/acme/shop#readme", SHOP],
    ["https://github.com/acme/shop/releases/tag/kit@1.0.0", `${SHOP}/releases/tag/kit@1.0.0`],
    ["github.com/Acme/Shop", "github.com/Acme/Shop"],
    ["https://git.example:8443/acme/shop", "git.example/acme/shop"],
    ["https://git.example:/acme/shop", "git.example/acme/shop"],
    ["ssh://git@[2001:DB8::1]:22/acme/shop", "[2001:db8::1]/acme/shop"],
    ["git@[2001:db8::1]:acme/shop", "[2001:db8::1]/acme/shop"],
    ["[2001:db8::1]/acme/shop", "[2001:db8::1]/acme/shop"],
    ["https://git.sr.ht/~jane/shop", "git.sr.ht/~jane/shop"],
    ["git@git.sr.ht:~jane/shop", "git.sr.ht/~jane/shop"],
    ["gitlab.com/acme/tools/web/shop", "gitlab.com/acme/tools/web/shop"],
    ["github.com/acme", "github.com/acme"],
  ])("of %s is %s", (given, address) => {
    expect(String(textOf(given))).toBe(address)
  })

  test("is read again from its own text as it was", () => {
    for (const given of [
      "git@[2001:db8::1]:acme/shop",
      "https://git.sr.ht/~jane/shop",
      "github-work:acme/a:b",
      "github.com/acme/shop.git.git",
    ]) {
      expect(textOf(textOf(given)!)).toBe(textOf(given)!)
    }
  })

  test.each([
    "https://jane:s3cret@github.com/acme/shop",
    "https://s3cret@github.com/acme/shop",
    "https://jane:s3cret@jane:s3cret@github.com/acme/shop",
    "ssh://s3cret@github.com:22/acme/shop",
    "s3cret@github.com:acme/shop",
    "s3cret@github.com/acme/shop",
  ])("holds no user and no password of %s", (given) => {
    expect(repositoryAddress(given)).toEqual({ host: "github.com", path: "acme/shop" })
  })

  // Each would have a part of the password in the path if it were taken for an address.
  test.each([
    "jane:s3cret@github.com:acme/shop",
    "jane:s3cret@github.com/acme/shop",
    "https://jane:s3/cret@github.com/acme/shop",
    "https://s3/cret@github.com/acme/shop",
    "https://s3/cr/et@github.com/acme/shop",
    "https://jane:12/s3/cret@github.com/acme/shop",
    "https://jane:s3?cret@github.com/acme/shop",
    "https://jane:s3#cret@github.com/acme/shop",
  ])("is none of %s, whose password is badly written", (given) => {
    expect(repositoryAddress(given)).toBeUndefined()
  })

  test.each([
    "",
    "/srv/git/shop.git",
    "./shop",
    "../shop",
    "~/code/shop",
    "~jane/shop",
    ".",
    "C:\\code\\shop",
    "C:/code/shop",
    "c:shop",
    "code\\shop",
    "file:///srv/git/shop.git",
    "FILE://host/srv/shop",
    "codecommit://acme/shop",
    "hg::https://host.example/acme/shop",
    "helper::shop",
    "github.com",
    "github.com/",
    "https://github.com",
    "https://github.com/",
    "git@github.com:",
    "git@github.com:.git",
    ":acme/shop",
    "https:///acme/shop",
    "github.com/acme//shop",
    "github.com/acme/./shop",
    "github.com/acme/../shop",
    "github.com/..",
    "../github.com/acme",
    "!github.com/acme",
    "github.com/acme/sh op",
    " github.com/acme/shop",
    "github.com/acme/shop\n",
    "github.com/acme/\u0007shop",
    "github.com/acme/\u3000shop",
    "https://git.example:port/acme/shop",
    "https://github.com/acme/shop/tree/kit@1.0.0/src",
  ])("is none of %j", (given) => {
    expect(repositoryAddress(given)).toBeUndefined()
  })

  test("has at most 300 characters", () => {
    const of = (length: number) => `a.example/${"a".repeat(length - "a.example/".length)}`
    expect(textOf(of(MAX_ADDRESS_CHARACTERS))).toBe(of(MAX_ADDRESS_CHARACTERS))
    expect(repositoryAddress(of(MAX_ADDRESS_CHARACTERS + 1))).toBeUndefined()
    expect(MAX_ADDRESS_CHARACTERS).toBe(300)
  })
})

describe("an entry fits an address", () => {
  test.each<[string, string, boolean]>([
    [SHOP, SHOP, true],
    ["github.com/acme", SHOP, true],
    ["GitHub.com/ACME/Shop", "github.com/acme/shop", true],
    ["gitlab.com/acme/tools", "gitlab.com/acme/tools/web/shop", true],
    ["github.com/acme", "github.com/acmeworks/shop", false],
    ["github.com/acme/shop", "github.com/acme", false],
    ["github.com/acme/shop", "github.com/acme/shop-web", false],
    ["git.example/acme", SHOP, false],
  ])("%s to %s: %p", (entry, address, is) => {
    expect(fits(repositoryAddress(entry)!, repositoryAddress(address)!)).toBe(is)
  })
})
