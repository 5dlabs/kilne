import type { ChangeRequestTerminology } from "@t3tools/client-runtime/source-control-clients";
import { msg, select } from "gt-react";

import { m } from "~/i18n/messages";

import { changeRequestTermKind } from "./changeRequestTerm";

import { checkoutFailureDescription, isBranchInProjectCheckout } from "./pullRequestDetail.logic";

export function offHeadPullRequestCheckoutToast(terminology: ChangeRequestTerminology) {
  return {
    type: "warning",
    title: m(msg("Checked out, but not confirmed on the latest commit")),
    description: m(
      msg`This checkout could not be confirmed at the ${select(
        { term: changeRequestTermKind(terminology) },
        {
          mr: "merge request",
          cr: "change request",
          other: "pull request",
        },
      )}'s latest commit, so its code may differ. Local commits or uncommitted work keep a checkout where it is.`,
    ),
  } as const;
}

/**
 * A failed worktree checkout. When the branch is already in the project folder, offer to work
 * there: it is the user's choice, because something else may be using that folder.
 */
export function pullRequestCheckoutFailureToast(
  failure: unknown,
  terminology: ChangeRequestTerminology,
  workInProjectFolder: (() => void) | null,
) {
  const offer = workInProjectFolder !== null && isBranchInProjectCheckout(failure);
  const termKind = changeRequestTermKind(terminology);
  const isTrail = terminology.singular === "trail";
  return {
    type: "error",
    title: offer
      ? isTrail
        ? m(msg("The trail's branch is in the project folder"))
        : m(
            msg`The ${select(
              { term: termKind },
              { mr: "merge request", cr: "change request", pr: "pull request" },
            )}'s branch is in the project folder`,
          )
      : isTrail
        ? m(msg("Could not prepare the trail checkout"))
        : m(
            msg`Could not prepare the ${select(
              { term: termKind },
              { mr: "merge request", cr: "change request", pr: "pull request" },
            )} checkout`,
          ),
    description: checkoutFailureDescription(failure),
    ...(offer
      ? {
          actionProps: {
            children: m(msg("Work in project folder")),
            onClick: workInProjectFolder,
          },
        }
      : {}),
  } as const;
}
