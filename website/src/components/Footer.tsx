import { Link } from "react-router-dom";
import { GitHubIcon, LinkedInIcon, XIcon } from "./BrandIcons";

const SOCIAL_LINKS = [
  {
    label: "AI Registry on LinkedIn",
    href: "https://www.linkedin.com/company/eclipse-ai-registry",
    Icon: LinkedInIcon,
  },
  { label: "AI Registry on X", href: "https://x.com/AI_Registry", Icon: XIcon },
  {
    label: "AI Registry on GitHub",
    href: "https://github.com/eclipsefdn-ai-registry/ai-registry-core",
    Icon: GitHubIcon,
  },
];

export function Footer() {
  return (
    <footer className="py-12 bg-background">
      <div className="max-w-6xl mx-auto px-4">
        <div className="flex flex-col md:flex-row justify-between items-center gap-6">
          <img
            src={`${import.meta.env.BASE_URL}logo.svg`}
            alt="AI Registry"
            className="h-6"
          />
          <div className="flex flex-wrap justify-center items-center gap-x-6 gap-y-2 text-sm text-muted-foreground [&>*]:whitespace-nowrap">
            <a
              href="https://status.ai.open-vsx.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Status
            </a>
            <a
              href="https://www.eclipse.org/legal/privacy/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Privacy Policy
            </a>
            <Link
              to="/terms"
              className="hover:text-foreground transition-colors"
            >
              Terms of Use
            </Link>
            <Link
              to="/publisher-agreement-v1.0"
              className="hover:text-foreground transition-colors"
            >
              Publisher Agreement
            </Link>
            <a
              href="https://github.com/eclipsefdn-ai-registry/ai-registry-core/blob/main/SECURITY.md"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Security
            </a>
            <a
              href="https://www.eclipse.org/legal/compliance/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Compliance
            </a>
            <a
              href="https://www.eclipse.org/legal/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Legal
            </a>
            <a
              href="https://www.eclipse.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Eclipse Foundation
            </a>
          </div>
        </div>
        <div className="mt-8 pt-8 border-t border-border flex flex-col md:flex-row justify-between items-center gap-4 text-center text-sm text-muted-foreground">
          <p>
            Copyright &copy; {new Date().getFullYear()}{" "}
            <a
              href="https://www.eclipse.org/"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Eclipse Foundation AISBL
            </a>
            . All Rights Reserved.
          </p>
          <div className="flex items-center gap-4">
            {SOCIAL_LINKS.map(({ label, href, Icon }) => (
              <a
                key={href}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={label}
                title={label}
                className="hover:text-foreground transition-colors"
              >
                <Icon className="h-4 w-4" />
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
