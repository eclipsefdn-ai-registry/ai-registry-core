import { Link } from "react-router-dom";
import { GitHubIcon } from "./BrandIcons";

export function Header() {
  return (
    <header className="border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-50">
      <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center group">
          <img
            src={`${import.meta.env.BASE_URL}logo.svg`}
            alt="AI Registry"
            className="h-8 w-auto"
          />
        </Link>
        <nav className="flex items-center gap-6">
          <Link
            to="/about"
            className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            About
          </Link>
          <Link
            to="/docs"
            className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            Documentation
          </Link>
          <a
            href="https://status.ai.open-vsx.org/"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
          >
            Status
          </a>
          <a
            href="https://github.com/eclipsefdn-ai-registry/ai-registry-core"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
            className="text-muted-foreground hover:text-foreground transition-colors"
          >
            <GitHubIcon className="h-5 w-5" />
          </a>
        </nav>
      </div>
    </header>
  );
}
