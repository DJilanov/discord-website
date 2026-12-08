import type { SignupView } from "@/lib/raids/contracts";
import {
  buildLabel,
  preferredBuild,
  lootBuild,
} from "@/lib/raids/signup-builds";

export function SignupBuildSummary({
  signup,
}: {
  signup: SignupView;
}): React.JSX.Element | null {
  if (!signup.buildOptions && !signup.lootOverride) return null;
  const preferred = preferredBuild(signup),
    loot = lootBuild(signup);
  return (
    <div className="raid-build-summary">
      {preferred && (
        <small>
          <strong>Preferred:</strong> {buildLabel(preferred)}
        </small>
      )}
      {!!signup.buildOptions?.alternatives.length && (
        <small>
          <strong>Also plays:</strong>{" "}
          {signup.buildOptions.alternatives.map(buildLabel).join(" / ")}
        </small>
      )}
      {(signup.status === "accepted" || signup.lootOverride) && loot && (
        <small>
          <strong>MS loot:</strong> {buildLabel(loot)}
          {signup.lootOverride
            ? ` · Agreed exception: ${signup.lootOverride.reason}`
            : " · assigned raid spec"}
        </small>
      )}
    </div>
  );
}
