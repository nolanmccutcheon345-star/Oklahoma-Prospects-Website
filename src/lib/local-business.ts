import { CLUB, LINKS } from "@/lib/club";

export const LOCAL_BUSINESS_JSONLD = {
  "@context": "https://schema.org",
  "@type": "SportsActivityLocation",
  name: CLUB.name,
  alternateName: [`${CLUB.shortName} Baseball`, `${CLUB.shortName} Softball`],
  description: `${CLUB.name} at the ${CLUB.venueName}. Book indoor batting cages, private baseball and softball lessons, and competitive teams in Broken Arrow, Oklahoma. Est. 2008.`,
  url: LINKS.site,
  telephone: CLUB.phoneTel,
  image: `${LINKS.site.replace(/\/$/, "")}/brand/facility.jpg`,
  address: {
    "@type": "PostalAddress",
    streetAddress: CLUB.addressLine1,
    addressLocality: "Broken Arrow",
    addressRegion: "OK",
    postalCode: "74011",
    addressCountry: "US",
  },
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      opens: "10:00",
      closes: "21:00",
    },
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Saturday"],
      opens: "10:00",
      closes: "20:00",
    },
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Sunday"],
      opens: "12:00",
      closes: "20:00",
    },
  ],
  sameAs: [LINKS.facebook, LINKS.instagram],
  brand: {
    "@type": "Brand",
    name: CLUB.name,
  },
};
