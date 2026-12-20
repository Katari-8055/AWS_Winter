/**
 * /signup (Phase 11).
 *
 * Signing up from scratch happens on the main auth screen, beside the demo
 * accounts, so /signup is that screen opened on its sign-up side (the
 * `?confirm=<email>` code step included).
 *
 * The one exception: somebody signed in and waiting (`pending`) who is
 * finishing or correcting their sign-up. They have no business with demo
 * accounts, so they get the flow on its own full-page frame.
 *
 * The flow itself - steps, validation, drafts, the server calls - lives in
 * components/auth/SignUpFlow.tsx and is unchanged.
 */

import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { AuthFrame } from '../components/AuthFrame.jsx';
import { SignUpFlow } from '../components/auth/SignUpFlow.jsx';
import { AuthHome } from './LoginPage.jsx';

export default function SignUpPage() {
  const { pending } = useAuth();
  const navigate = useNavigate();

  if (pending) {
    return <SignUpFlow Frame={AuthFrame} onHaveAccount={() => navigate('/login?mode=signin')} />;
  }
  return <AuthHome initial="signup" />;
}
