import { Link } from 'react-router-dom';
import { PageHead } from '../components/ui';

export default function NotFound() {
  return (
    <>
      <PageHead
        kicker="404"
        title="No such panel"
        sub="That address does not match any view in Fleet Posture."
      />
      <Link className="btn btn-primary" to="/">
        Back to the overview
      </Link>
    </>
  );
}
