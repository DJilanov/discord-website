"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import {
  specializationsByClass,
  type ClassName,
} from "@/lib/raids/specializations";
import {
  buildKey,
  buildLabel,
  type CombatBuild,
} from "@/lib/raids/signup-builds";

interface Props {
  className: ClassName;
  preferred: CombatBuild;
  alternatives: CombatBuild[];
  disabled: boolean;
  onChange: (builds: CombatBuild[]) => void;
}

export function BuildOptionsEditor({
  className,
  preferred,
  alternatives,
  disabled,
  onChange,
}: Props): React.JSX.Element {
  const [spec, setSpec] = useState<string>(
    specializationsByClass[className][0],
  );
  const [role, setRole] = useState<CombatBuild["role"]>("damage");
  const [ready, setReady] = useState(false);
  const options = specializationsByClass[className];
  const specialization = options.find((value) => value === spec) ?? options[0];
  const candidate: CombatBuild = { specialization, role };
  const duplicate =
    buildKey(candidate) === buildKey(preferred) ||
    alternatives.some((build) => buildKey(build) === buildKey(candidate));
  return (
    <fieldset className="raid-build-options" disabled={disabled}>
      <legend>
        I can also play… <span className="fine-print">Optional off-specs</span>
      </legend>
      <p className="fine-print">
        Your preferred build is {buildLabel(preferred)}. Offer only builds you
        can bring geared and prepared. The leader chooses one role for this
        raid.
      </p>
      {alternatives.length > 0 && (
        <ul className="raid-build-choice-list">
          {alternatives.map((build) => (
            <li key={buildKey(build)}>
              <span>{buildLabel(build)}</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove off-spec ${buildLabel(build)}`}
                onClick={() =>
                  onChange(
                    alternatives.filter(
                      (choice) => buildKey(choice) !== buildKey(build),
                    ),
                  )
                }
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="raid-build-fields">
        <label>
          Off-spec
          <select
            aria-label="Off-spec"
            value={specialization}
            onChange={(input) => {
              setSpec(input.currentTarget.value);
              setReady(false);
            }}
          >
            {options.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Off-spec role
          <select
            aria-label="Off-spec role"
            value={role}
            onChange={(input) => {
              setRole(input.currentTarget.value as CombatBuild["role"]);
              setReady(false);
            }}
          >
            <option value="damage">DPS</option>
            <option value="healer">Healer</option>
            <option value="tank">Tank</option>
          </select>
        </label>
      </div>
      <label className="raid-check">
        <input
          type="checkbox"
          checked={ready}
          onChange={(input) => setReady(input.currentTarget.checked)}
        />
        I can bring the gear and consumables for this off-spec.
      </label>
      <button
        type="button"
        className="button secondary"
        disabled={!ready || duplicate || alternatives.length >= 8}
        onClick={() => {
          onChange([...alternatives, candidate]);
          setReady(false);
        }}
      >
        <Plus size={14} /> Add off-spec
      </button>
      <p className="fine-print">
        MS loot follows the assigned raid spec. Any exception must be agreed
        with the leader and shown in your confirmation.
      </p>
      <label className="raid-check">
        <input type="checkbox" name="saveBuildPreferences" defaultChecked />
        Remember these choices for this character.
      </label>
    </fieldset>
  );
}
