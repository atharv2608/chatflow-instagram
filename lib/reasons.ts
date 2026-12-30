/** Turns a stored reason, such as "permanent 100/2534025", into something the owner can act on. */
export function explain(reason: string | null): string {
  if (!reason) return "Something went wrong.";
  if (reason === "comment too old") return "The comment was almost 7 days old before its turn came. Instagram doesn’t allow a DM after that.";
  if (reason === "Instagram never answered") return "Instagram didn’t answer after several tries, so it isn’t known whether the DM arrived.";
  if (reason.includes("failures in a row")) return "Ten DMs in a row were refused, so ChatFlow stopped sending these to protect your account.";
  if (reason.includes("limit used")) return "Close to Instagram’s limit, so ChatFlow is taking a short break.";
  const code = reason.split(" ").at(-1) ?? "";
  if (code.endsWith("/2534025")) return "Instagram doesn’t allow a DM for this comment. It may be deleted, or already answered.";
  if (code.endsWith("/2534022")) return "More than 24 hours passed since this person last tapped or wrote, so Instagram doesn’t allow a DM.";
  if (code.startsWith("551")) return "This person can’t receive messages from you right now.";
  if (code.startsWith("190")) return "Instagram’s access token stopped working. A new one is needed.";
  if (code.endsWith("/2534029")) return "Instagram has blocked this account from sending messages.";
  if (code.endsWith("/2534041")) return "Message access is off in the Instagram app. Turn on “Allow access to messages” under connected tools.";
  if (code.endsWith("/2534037")) return "Another connected app is handling this conversation.";
  if (reason.startsWith("limited")) return "Instagram’s sending limit was reached.";
  if (reason.startsWith("temporary")) return "Instagram kept having a problem on its side.";
  return `Instagram refused the message (code ${code}).`;
}
