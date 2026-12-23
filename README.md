# Workday Autofill Fixer

Workday's "Autofill with résumé" gets work experience wrong: titles cut off at commas, the city glued onto the company name, a parent employer turned into an empty job, and descriptions mashed together. Fixing it by hand on every application gets old fast.

This userscript fixes it. You fill **one** Workday application correctly, capture it, and from then on one click corrects every other Workday application. It also speeds up the Skills box.

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) (Chrome, Brave, Edge, Firefox, Safari).
2. Click **[Install workday-fixer.user.js](https://raw.githubusercontent.com/kushariforyou/workday-autofill-fixer/main/workday-fixer.user.js)**. Tampermonkey opens and offers to install it. It will also offer updates when this repo changes.
3. Open any Workday job application (`*.myworkdayjobs.com` or `*.myworkdaysite.com`). Three buttons appear at the bottom right.

## Use

**First time: capture your profile**

1. Start any Workday application and go to the **My Experience** step.
2. Correct every job by hand: title, company, location, description and start date. Add your skills to the Skills box.
3. Click **Capture my profile**, check the summary and confirm.

**Every application after that**

1. Let Workday autofill from your résumé as usual.
2. On **My Experience**, click **Fix my Workday**. Each job is matched to your saved profile by its start month and year (or by company name if the date is missing) and corrected.
3. Click **Add skills**. It types each saved skill into the Skills box; you press **Enter** (or click the closest match if Workday words it differently). It moves on by itself. Use **Skip this skill** if Workday has nothing close.
4. Review the page and click **Save and Continue**.

**Tampermonkey menu** (click the Tampermonkey icon on a Workday page)

- **View my saved profile**
- **Export my profile**: downloads `workday-profile.json` and copies it to the clipboard. Keep it as a backup or move it to another browser.
- **Import a profile**: paste a profile JSON. You can also write one by hand (format below).
- **Delete my saved profile**

## Profile format

```json
{
  "version": 1,
  "experiences": [
    {
      "start": "3/2018",
      "title": "Director, IT",
      "company": "Example Corp",
      "location": "Toronto, Canada",
      "description": "• First achievement\n• Second achievement"
    }
  ],
  "skills": ["ServiceNow", "ITIL", "AWS"]
}
```

`start` is month/year with no leading zero. It's how jobs are matched, so two jobs at the same company are kept apart.

## Privacy

- Your profile is stored only in Tampermonkey's storage in your browser. The script makes no network requests and sends nothing anywhere.
- It only runs on Workday job sites.
- Capture only reads the page you're on and always asks you to confirm before saving.

## Limits

- Workday only accepts a real **Enter** key in the Skills box, so adding skills needs you to press Enter once per skill. Scripts can't do that part for you.
- Start and end dates themselves aren't changed; check them on the page.
- Workday changes its pages from time to time. If a button stops working, open an issue with the Workday site you were on.

## License

MIT
