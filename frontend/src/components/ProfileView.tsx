import { Fragment } from "react";
import { describeFields, type ProfileContent } from "./profileContent";

// Shows a saved profile without inputs, for a version opened from the history.
export function ProfileView({ content }: { content: ProfileContent }) {
  return (
    <dl className="profile-view">
      {describeFields(content).map((field) => (
        <Fragment key={field.label}>
          <dt>{field.label}</dt>
          <dd className="multiline">{field.text}</dd>
        </Fragment>
      ))}
    </dl>
  );
}
