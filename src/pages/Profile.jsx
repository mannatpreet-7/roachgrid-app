
import { useCulture } from "../hooks/useCulture";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bookmark,
  BookOpen,
  Radio,
  UserRound,
  ArrowUpRight,
  Trash2,
  Download,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { PageTitle, Empty, AsyncState } from "../components/UI";
import { formatDate } from "../utils/storage";

const PROFILE_USER_ID = 1;

export default function Profile() {
  const {
    data,
    update,
    theme,
    toggleTheme,
    toggleSaved,
    toggleFavorite,
    notify,
  } = useApp();

  const [name, setName] = useState(data.profile?.name || "");
  const [bio, setBio] = useState(data.profile?.bio || "");
  const [contactNumber, setContactNumber] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);

  const culture = useCulture();

  // Load profile from MySQL
  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      try {
        const response = await fetch(
          `/api/users/${PROFILE_USER_ID}`
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(result.message || "Could not load profile");
        }

        if (cancelled) return;

        const displayName = result.display_name || "";
        const userBio = result.bio || "";
        const phone = result.contact_number || "";

        setName(displayName);
        setBio(userBio);
        setContactNumber(phone);

        update((current) => ({
          ...current,
          profile: {
            name: displayName,
            bio: userBio,
          },
        }));

      } catch (error) {
        if (!cancelled) {
          console.error("Profile loading error:", error);
          notify(error.message || "Could not load profile.");
        }
      } finally {
        if (!cancelled) {
          setLoadingProfile(false);
        }
      }
    }

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, []);

  // Save profile to MySQL
  async function saveProfile(e) {
    e.preventDefault();

    if (contactNumber.trim().length > 15) {
      notify("Contact number cannot exceed 15 characters.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch(
        `/api/users/${PROFILE_USER_ID}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            display_name: name.trim(),
            bio: bio.trim(),
            contact_number: contactNumber.trim(),
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || result.error || "Profile save failed");
      }

      update((current) => ({
        ...current,
        profile: {
          name: name.trim(),
          bio: bio.trim(),
        },
      }));

      notify("Profile successfully saved to database!");

    } catch (error) {
      console.error("Profile saving error:", error);
      notify(error.message || "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  const favoriteItems = [
    ...(culture.data?.language.spoken || []).flatMap((l) =>
      l.phrases.map((p, i) => ({
        id: `phrase:${l.name}:${i}`,
        title: p.local,
        description: p.phrase,
      }))
    ),
    ...(culture.data?.festivals.items || []).map((p, i) => ({
      id: `festival:${i}`,
      title: p.name,
      description: p.season,
    })),
  ].filter((p) => data.favorites.includes(p.id));

  function exportData() {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");

    a.href = url;
    a.download = "roachgrid-local-data.json";
    a.click();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    notify("Local data export downloaded.");
  }

  async function clearProfile() {
    const confirmed = window.confirm(
      "Clear your profile name, bio and contact number from the database? Your saved places, cultural favorites and community updates will remain."
    );

    if (!confirmed) return;

    try {
      const response = await fetch(
        `/api/users/${PROFILE_USER_ID}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            display_name: "",
            bio: "",
            contact_number: "",
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.message || result.error || "Could not clear profile");
      }

      setName("");
      setBio("");
      setContactNumber("");

      update((current) => ({
        ...current,
        profile: {
          name: "",
          bio: "",
        },
      }));

      notify("Profile details cleared from database.");

    } catch (error) {
      console.error("Profile clearing error:", error);
      notify(error.message || "Could not clear profile.");
    }
  }

  return (
    <>
      <PageTitle
        eyebrow="MAKE IT YOUR OWN"
        title="Your little corner of the grid."
        description="Manage your profile and RoachGrid activity in one place."
      />

      <section className="profile-banner">
        <span className="profile-avatar">
          <UserRound size={36} />
        </span>

        <div>
          <h2>{name || "Hello, local explorer."}</h2>

          <p>
            {bio ||
              "A fresh perspective starts with a little curiosity."}
          </p>

          <span className="badge">Database-connected profile</span>
        </div>
      </section>

      <div className="stats-grid">
        {[
          [Bookmark, data.saved.length, "Saved places"],
          [BookOpen, data.favorites.length, "Cultural favorites"],
          [Radio, data.updates.length, "Your contributions"],
        ].map(([I, n, t]) => (
          <div className="stat" key={t}>
            <I size={21} />
            <b>{n}</b>
            <span>{t}</span>
          </div>
        ))}
      </div>

      <div className="profile-grid">
        <section className="panel">
          <h2>Your preferences</h2>

          <form onSubmit={saveProfile}>
            <label>
              Display name

              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                placeholder="What should we call you?"
              />
            </label>

            <label>
              A little about you

              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={200}
                rows={3}
                placeholder="The kind of places you love…"
              />
            </label>

            <label>
              Contact number

              <input
                type="tel"
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                maxLength={15}
                placeholder="Enter your contact number"
              />
            </label>

            <button
              className="button primary"
              type="submit"
              disabled={saving || loadingProfile}
            >
              {saving
                ? "Saving..."
                : loadingProfile
                  ? "Loading profile..."
                  : "Save preferences"}
            </button>
          </form>

          <div className="setting-row">
            <span>
              <b>Appearance</b>
              <small>
                {theme === "dark" ? "Dark" : "Light"} theme · saved on this
                device
              </small>
            </span>

            <button className="button" onClick={toggleTheme}>
              Switch to {theme === "dark" ? "light" : "dark"}
            </button>
          </div>

          <div className="data-settings">
            <h3>Your data, your device.</h3>

            <p>
              Maps, weather, geocoding and routing contact external providers.
              Your profile details are stored in the RoachGrid database.
              This version uses a shared demo user rather than individual login
              accounts.
            </p>

            <button className="text-button" onClick={exportData}>
              <Download size={15} /> Export my local data
            </button>

            <button
              className="text-button danger"
              onClick={clearProfile}
              disabled={saving || loadingProfile}
            >
              <Trash2 size={15} /> Clear profile details
            </button>
          </div>
        </section>

        <div>
          <section className="panel">
            <div className="section-heading">
              <h2>Saved places</h2>

              <Link className="text-button" to="/explore">
                Explore <ArrowUpRight size={14} />
              </Link>
            </div>

            {!data.saved.length ? (
              <Empty title="Keep your next find.">
                Save places from Explore to come back to them.
              </Empty>
            ) : (
              data.saved.map((p) => (
                <article className="saved-row" key={p.id}>
                  <Link to={`/explore?lat=${p.lat}&lon=${p.lon}`}>
                    <b>{p.name}</b>
                    <small>{p.address || p.category}</small>
                  </Link>

                  <button
                    className="icon-btn"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => toggleSaved(p)}
                  >
                    <Trash2 size={15} />
                  </button>
                </article>
              ))
            )}
          </section>

          <section className="panel">
            <h2>Cultural favorites</h2>

            <AsyncState state={culture} />

            {!culture.loading &&
              !culture.error &&
              !favoriteItems.length && (
                <Empty title="Words worth keeping.">
                  Favorite a phrase or festival from Culture.
                </Empty>
              )}

            {favoriteItems.map((p) => (
              <article className="saved-row" key={p.id}>
                <Link to="/culture">
                  <b>{p.title}</b>
                  <small>{p.description}</small>
                </Link>

                <button
                  className="icon-btn"
                  onClick={() => toggleFavorite(p.id)}
                  aria-label={`Remove favorite ${p.title}`}
                >
                  <Trash2 size={15} />
                </button>
              </article>
            ))}
          </section>

          <section className="panel">
            <h2>Your recent activity</h2>

            {!data.updates.length ? (
              <Empty title="Nothing to look back on yet.">
                Your contributions will appear here.
              </Empty>
            ) : (
              data.updates.slice(0, 5).map((p) => (
                <Link to="/updates" className="saved-row" key={p.id}>
                  <b>{p.title}</b>
                  <small>{formatDate(p.createdAt)}</small>
                </Link>
              ))
            )}
          </section>
        </div>
      </div>
    </>
  );
}
