import {
  getSavedPlaces,
  savePlace,
  removeSavedPlace,
  getCulturalFavorites,
  saveCulturalFavorite,
  removeCulturalFavorite,
  getUpdates,
} from "../api/services";

import { createContext, useContext, useEffect, useRef, useState } from "react";

import { read, write, initialData, initialLocation } from "../utils/storage";

const Context = createContext(null);

export function AppProvider({ children }) {
  const [data, setData] = useState(initialData);
  const dataRef = useRef(data);
  dataRef.current = data;

  const [theme, setTheme] = useState(() =>
    read(
      "pref:theme",
      matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    ),
  );
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const [location, setLocationState] = useState(initialLocation);
  const [notice, setNotice] = useState("");

  // ==========================================
  // THEME & NOTIFICATIONS
  // ==========================================

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!notice) return;

    const t = setTimeout(() => setNotice(""), 6000);

    return () => clearTimeout(t);
  }, [notice]);

  // ==========================================
  // LOAD INITIAL MYSQL DATA
  // ==========================================

  useEffect(() => {
    let active = true;

    const loaders = [
      ["saved", getSavedPlaces, "saved places"],
      ["favorites", getCulturalFavorites, "cultural favorites"],
      ["updates", getUpdates, "community updates"],
    ];

    loaders.forEach(([field, load, label]) => {
      load()
        .then((value) => {
          if (!active) return;

          const next = { ...dataRef.current, [field]: value };
          dataRef.current = next;

          try {
            write("app-v1", next);
          } catch {
            /* Offline cache write is optional. */
          }

          setData((current) => ({
            ...current,
            [field]: value,
          }));
        })
        .catch((error) => {
          if (active) {
            setNotice(`Could not load ${label}: ${error.message}`);
          }
        });
    });

    return () => {
      active = false;
    };
  }, []);

  // ==========================================
  // UPDATE APPLICATION DATA
  // ==========================================

  function update(fn) {
    try {
      const next = fn(dataRef.current);

      write("app-v1", next);
      dataRef.current = next;
      setData(next);

      return true;
    } catch (e) {
      setNotice(e.message);
      return false;
    }
  }

  // ==========================================
  // PREFERENCES
  // ==========================================

  function toggleTheme() {
    try {
      const next = themeRef.current === "dark" ? "light" : "dark";

      write("pref:theme", next);
      themeRef.current = next;
      setTheme(next);
    } catch (e) {
      setNotice(e.message);
    }
  }

  function setLocation(p) {
    setLocationState(p);

    try {
      write("pref:last-position", p);
    } catch (e) {
      setNotice(e.message);
    }
  }

  // ==========================================
  // SAVED PLACES - MYSQL
  // ==========================================

  async function toggleSaved(place) {
    const existing = dataRef.current.saved.find((p) => p.id === place.id);

    try {
      if (existing) {
        if (!existing.placeId) {
          throw new Error("Saved place ID is missing. Please refresh.");
        }

        await removeSavedPlace(existing.placeId);

        update((d) => ({
          ...d,
          saved: d.saved.filter((p) => p.id !== place.id),
        }));

        setNotice("Place removed from saved places.");
      } else {
        const savedPlace = await savePlace(place);

        update((d) => ({
          ...d,
          saved: d.saved.some((p) => p.id === savedPlace.id)
            ? d.saved
            : [...d.saved, savedPlace],
        }));

        setNotice("Place saved successfully!");
      }
    } catch (error) {
      setNotice(error.message || "Could not update saved places.");
    }
  }

  // ==========================================
  // CULTURAL FAVORITES - MYSQL
  // ==========================================

  async function toggleFavorite(id) {
    const existing = dataRef.current.favorites.includes(id);

    try {
      if (existing) {
        await removeCulturalFavorite(id);

        update((d) => ({
          ...d,
          favorites: d.favorites.filter((item) => item !== id),
        }));

        setNotice("Favorite removed.");
      } else {
        await saveCulturalFavorite(id);

        update((d) => ({
          ...d,
          favorites: d.favorites.includes(id)
            ? d.favorites
            : [...d.favorites, id],
        }));

        setNotice("Favorite saved successfully!");
      }
    } catch (error) {
      setNotice(error.message || "Could not update cultural favorites.");
    }
  }

  // ==========================================
  // CONTEXT PROVIDER
  // ==========================================

  return (
    <Context.Provider
      value={{
        data,
        update,
        theme,
        toggleTheme,
        location,
        setLocation,
        toggleSaved,
        toggleFavorite,
        notify: setNotice,
      }}
    >
      {children}

      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </Context.Provider>
  );
}

export const useApp = () => useContext(Context);
