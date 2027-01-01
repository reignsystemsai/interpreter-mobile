/** Everything you can say to Helux. Shown in plus → Commands (and when you say "commands"). */
export const COMMANDS: { group: string; items: [string, string][] }[] = [
  { group: 'Anywhere', items: [
    ['“Home” or “Helux”', 'Back to the home screen'],
    ['“Helux, …” + any question', 'Ask Helux anything'],
    ['“Commands” or “What can I say?”', 'Show this list'],
    ['“Cancel”', 'Stop what’s open'],
    ['“Stop”', 'Stop reading, stop the call list, or stop the contacts'],
  ] },
  { group: 'Calls', items: [
    ['“Phone”', 'Helux asks who to call'],
    ['“Call [name]”', 'Calls them right away'],
    ['“Answer” / “Decline”', 'When a call is ringing'],
    ['“Recents” · “Keypad”', 'Open those screens'],
  ] },
  { group: 'Texts', items: [
    ['“Text”', 'Helux asks who, then you say your message'],
    ['“Text [name] [message]”', 'All in one breath'],
    ['“Helux text mode”', 'Talk — your words go in the message; Helux reads their texts to you'],
    ['“Send”', 'Send the message'],
    ['“Redo it”', 'Say your message again'],
    ['“Helux, help me respond”', 'He reads back through the messages'],
    ['“Enough”', 'He stops reading and gives you a couple of replies'],
    ['Tell him how you feel', 'He rewrites the replies to match'],
    ['“Something different”', 'Two new replies'],
    ['“Use the first / second one”', 'Puts that reply in your message'],
    ['“Search messages”', 'Search every conversation'],
    ['Plus → Disappearing mode', 'Messages vanish after reading; gone from the server when you close'],
  ] },
  { group: 'Email', items: [
    ['“Email”', 'Helux asks who, the subject and the message'],
  ] },
  { group: 'Categories', items: [
    ['“Categories”', 'Opens your categories'],
    ['“Business contacts” · “Personal contacts” · “Customers” · “Favorites”', 'Open that section'],
    ['“Slow down” · “Speed it up” · “Stop”', 'Control the rolling list'],
    ['“Add a contact”', 'Add someone straight into a section'],
  ] },
  { group: 'PREPHUB (business)', items: [
    ['“Helux, how many DPA ready leads do we have?”', 'Live count from PREPHUB'],
    ['“Start calling them”', 'Dials each one, one after another'],
    ['“Have Daisy call [name]”', 'Daisy makes the call'],
    ['“At 8 a.m. call [name] and tell them…, call [name]…, and text [name]…”', 'One list, one yes. It all goes out at that time'],
    ['“Take [name] off the list” · “Cancel the list”', 'Any time before it goes out'],
    ['“Have Daisy email [name]”', 'Daisy drafts it — say “send it”'],
    ['“Has Daisy called them?”', 'What Daisy did and when'],
    ['“Read me the transcripts”', 'Helux reads Daisy’s calls'],
  ] },
  { group: 'Training', items: [
    ['“Pull up my training”', 'Today’s checklist: morning, gym and cardio'],
    ['“What am I training today?” · “What am I training tomorrow?”', 'He tells you and opens it'],
    ['“How’s my training week?” · “How’s my cardio?” · “Am I getting stronger?”', 'Your progress'],
    ['“Show my progress pics”', 'Latest photos first, and add another'],
    ['“Close my training”', 'Puts it away'],
  ] },
  { group: 'Phone', items: [
    ['“Settings” · “Agents” · “Agents report”', 'Open those screens'],
  ] },
];
