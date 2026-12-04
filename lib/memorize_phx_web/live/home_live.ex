defmodule MemorizePhxWeb.HomeLive do
  use MemorizePhxWeb, :live_view

  @impl true
  def mount(_params, _session, socket) do
    sample = sample_text()

    socket =
      socket
      |> assign(
        page_title: "Memorize by heart",
        items: [sample],
        active_id: sample.id,
        form: to_form(%{"title" => sample.title, "body" => sample.body}, as: :text),
        mode: "reveal",
        chunk_unit: "words",
        chunk_size: 4,
        chunk_index: 0,
        hide_level: 45,
        hidden: MapSet.new(),
        revealed: MapSet.new(),
        answer: "",
        guesses: %{},
        order_pick: [],
        feedback: nil,
        status: "Saved in this session"
      )
      |> sync_active_form()

    {:ok, socket}
  end

  @impl true
  def handle_event("validate", %{"text" => params}, socket) do
    {:noreply, assign(socket, form: to_form(params, as: :text), status: "Unsaved changes")}
  end

  def handle_event("save", %{"text" => params}, socket) do
    title = params |> Map.get("title", "") |> String.trim() |> blank_to("Untitled")
    body = params |> Map.get("body", "") |> String.trim()

    if body == "" do
      {:noreply, assign(socket, feedback: {:error, "Add some text before saving."})}
    else
      case Enum.find(socket.assigns.items, &(&1.id == socket.assigns.active_id)) do
        nil ->
          item = new_item(title, body)
          items = [item | socket.assigns.items]

          {:noreply,
           socket
           |> assign(
             items: items,
             active_id: item.id,
             status: "Saved",
             feedback: {:ok, "Text saved."}
           )
           |> sync_active_form()
           |> reset_practice()}

        item ->
          item = %{item | title: title, body: body, updated_at: now()}
          items = replace_item(socket.assigns.items, item)

          {:noreply,
           socket
           |> assign(items: items, status: "Saved", feedback: {:ok, "Text saved."})
           |> sync_active_form()}
      end
    end
  end

  def handle_event("new", _params, socket) do
    {:noreply,
     socket
     |> assign(
       active_id: nil,
       form: to_form(%{"title" => "", "body" => ""}, as: :text),
       status: "New draft",
       feedback: nil,
       answer: ""
     )
     |> reset_practice()}
  end

  def handle_event("select", %{"id" => id}, socket) do
    if Enum.any?(socket.assigns.items, &(&1.id == id)) do
      {:noreply,
       socket
       |> assign(active_id: id, feedback: nil, answer: "")
       |> sync_active_form()
       |> reset_practice()}
    else
      {:noreply, socket}
    end
  end

  def handle_event("delete", %{"id" => id}, socket) do
    items = Enum.reject(socket.assigns.items, &(&1.id == id))

    active_id =
      if socket.assigns.active_id == id,
        do: List.first(items) && List.first(items).id,
        else: socket.assigns.active_id

    {:noreply,
     socket
     |> assign(items: items, active_id: active_id, status: "Deleted", feedback: nil)
     |> sync_active_form()
     |> reset_practice()}
  end

  def handle_event("mode", %{"mode" => mode}, socket)
      when mode in ["reveal", "slider", "blanks", "first", "type", "listen", "order"] do
    socket = assign(socket, mode: mode, feedback: nil, answer: "", guesses: %{}, order_pick: [])

    socket =
      cond do
        mode == "blanks" ->
          ensure_blanks(socket, true)

        mode == "order" ->
          reset_order(socket)

        mode in ["slider", "listen", "reveal", "first", "type"] ->
          assign(socket, revealed: MapSet.new(), hidden: MapSet.new())

        true ->
          socket
      end

    {:noreply, socket}
  end

  def handle_event("chunk_size", params, socket) do
    size =
      params
      |> Map.get("size", params |> Map.get("value", "4"))
      |> to_string()
      |> String.to_integer()
      |> clamp(1, 24)

    items = Enum.map(socket.assigns.items, &%{&1 | known_chunks: MapSet.new(), progress: 0})

    socket =
      assign(socket,
        chunk_size: size,
        chunk_index: 0,
        hidden: MapSet.new(),
        revealed: MapSet.new(),
        guesses: %{},
        order_pick: [],
        items: items,
        feedback: {:ok, "Section size changed. Progress reset."}
      )

    {:noreply, if(socket.assigns.mode == "order", do: reset_order(socket), else: socket)}
  end

  def handle_event("chunk_unit", %{"unit" => unit}, socket) when unit in ["words", "lines"] do
    items = Enum.map(socket.assigns.items, &%{&1 | known_chunks: MapSet.new(), progress: 0})

    socket =
      assign(socket,
        chunk_unit: unit,
        chunk_index: 0,
        hidden: MapSet.new(),
        revealed: MapSet.new(),
        guesses: %{},
        order_pick: [],
        items: items,
        feedback: {:ok, "Section mode changed. Progress reset."}
      )

    {:noreply, if(socket.assigns.mode == "order", do: reset_order(socket), else: socket)}
  end

  def handle_event("hide_level", params, socket) do
    level =
      params
      |> Map.get("level", params |> Map.get("value", "45"))
      |> to_string()
      |> String.to_integer()
      |> clamp(10, 90)

    {:noreply,
     socket
     |> assign(hide_level: level, revealed: MapSet.new(), guesses: %{})
     |> ensure_blanks(true)}
  end

  def handle_event("fill_blanks", params, socket) do
    guesses = params |> Map.get("g", %{})
    {:noreply, check_blanks(socket, guesses)}
  end

  def handle_event("prev", _params, socket), do: {:noreply, move_chunk(socket, -1)}
  def handle_event("next", _params, socket), do: {:noreply, move_chunk(socket, 1)}

  def handle_event("new_blanks", _params, socket) do
    {:noreply, socket |> assign(revealed: MapSet.new(), guesses: %{}) |> ensure_blanks(true)}
  end

  def handle_event("reveal_all", _params, socket) do
    {:noreply, assign(socket, revealed: socket.assigns.hidden)}
  end

  def handle_event("hide_all", _params, socket) do
    {:noreply, assign(socket, revealed: MapSet.new())}
  end

  def handle_event("pick_order", %{"word" => word}, socket) do
    {:noreply, assign(socket, order_pick: socket.assigns.order_pick ++ [word])}
  end

  def handle_event("undo_order", _params, socket) do
    {:noreply, assign(socket, order_pick: Enum.drop(socket.assigns.order_pick, -1))}
  end

  def handle_event("reset_order", _params, socket) do
    {:noreply, assign(socket, order_pick: [], feedback: nil)}
  end

  def handle_event("check_order", _params, socket) do
    item = active_item(socket.assigns)
    if is_nil(item), do: {:noreply, socket}, else: {:noreply, check_order(socket, item)}
  end

  def handle_event("toggle_word", %{"index" => index}, socket) do
    index = String.to_integer(index)

    cond do
      socket.assigns.mode in ["reveal", "slider"] ->
        {:noreply, assign(socket, revealed: toggle(socket.assigns.revealed, index))}

      socket.assigns.mode == "blanks" and MapSet.member?(socket.assigns.hidden, index) ->
        {:noreply, assign(socket, revealed: toggle(socket.assigns.revealed, index))}

      true ->
        {:noreply, socket}
    end
  end

  def handle_event("mark_known", _params, socket) do
    item = active_item(socket.assigns)
    if is_nil(item), do: {:noreply, socket}, else: {:noreply, toggle_known(socket, item)}
  end

  def handle_event("answer", %{"answer" => answer}, socket) do
    {:noreply, assign(socket, answer: answer)}
  end

  def handle_event("check", _params, socket) do
    item = active_item(socket.assigns)
    if is_nil(item), do: {:noreply, socket}, else: {:noreply, check_answer(socket, item)}
  end

  def handle_event("import", %{"data" => data}, socket) do
    case Jason.decode(data) do
      {:ok, payload} ->
        incoming = normalize_import(payload)
        items = merge_items(socket.assigns.items, incoming)
        active_id = socket.assigns.active_id || (List.first(items) && List.first(items).id)

        {:noreply,
         socket
         |> assign(
           items: items,
           active_id: active_id,
           feedback: {:ok, "Imported #{length(incoming)} text(s)."},
           status: "Imported"
         )
         |> sync_active_form()
         |> reset_practice()}

      _ ->
        {:noreply,
         assign(socket, feedback: {:error, "Import failed. Use a JSON export from this app."})}
    end
  end

  defp toggle_known(socket, item) do
    idx = socket.assigns.chunk_index
    known = item.known_chunks || MapSet.new()

    known =
      if MapSet.member?(known, idx), do: MapSet.delete(known, idx), else: MapSet.put(known, idx)

    item = %{item | known_chunks: known, updated_at: now()} |> with_progress(socket.assigns)
    items = replace_item(socket.assigns.items, item)

    msg =
      if MapSet.member?(known, idx),
        do: "Section marked as learned.",
        else: "Section marked as not learned."

    assign(socket, items: items, feedback: {:ok, msg}, status: "Saved")
  end

  defp check_answer(socket, item) do
    expected = item |> current_chunk_text(socket.assigns) |> normalize_text()
    got = socket.assigns.answer |> normalize_text()

    cond do
      got == "" ->
        assign(socket, feedback: {:error, "Type the section, then check it."})

      got == expected ->
        known = (item.known_chunks || MapSet.new()) |> MapSet.put(socket.assigns.chunk_index)
        item = %{item | known_chunks: known, updated_at: now()} |> with_progress(socket.assigns)
        items = replace_item(socket.assigns.items, item)

        assign(socket,
          items: items,
          feedback: {:ok, "Exact match. Move to the next section."},
          status: "Saved"
        )

      true ->
        score = similarity(expected, got)

        assign(socket,
          feedback:
            {:error, "Close: #{score}% of words matched. Check the missing words and try again."}
        )
    end
  end

  defp check_blanks(socket, guesses) do
    item = active_item(socket.assigns)

    if is_nil(item) do
      socket
    else
      {start_idx, end_idx, _total, _count} = current_range(item, socket.assigns)

      target =
        item.body
        |> tokens(socket.assigns)
        |> Enum.filter(
          &(&1.word? and &1.index >= start_idx and &1.index < end_idx and
              MapSet.member?(socket.assigns.hidden, &1.index))
        )

      if target == [] do
        assign(socket, feedback: {:error, "No blanks in this section yet."})
      else
        {okc, misses} =
          Enum.reduce(target, {0, []}, fn token, {okc, misses} ->
            guess = guesses |> Map.get(to_string(token.index), "") |> normalize_text()
            want = normalize_text(token.value)

            if guess != "" and guess == want,
              do: {okc + 1, misses},
              else: {okc, misses ++ [token.value]}
          end)

        if misses == [] do
          known = (item.known_chunks || MapSet.new()) |> MapSet.put(socket.assigns.chunk_index)
          item = %{item | known_chunks: known, updated_at: now()} |> with_progress(socket.assigns)
          items = replace_item(socket.assigns.items, item)

          assign(socket,
            items: items,
            revealed: socket.assigns.hidden,
            feedback: {:ok, "All blanks correct."},
            status: "Saved"
          )
        else
          score = round(okc / length(target) * 100)

          assign(socket,
            feedback:
              {:error,
               "#{score}% correct. Missed: #{misses |> Enum.take(4) |> Enum.join(", ")}#{if length(misses) > 4, do: "…", else: ""}"}
          )
        end
      end
    end
  end

  defp check_order(socket, item) do
    expected = current_chunk_words(item, socket.assigns)
    got = socket.assigns.order_pick

    cond do
      got == [] ->
        assign(socket, feedback: {:error, "Pick the words in order first."})

      normalize_text(Enum.join(got, " ")) == normalize_text(Enum.join(expected, " ")) ->
        known = (item.known_chunks || MapSet.new()) |> MapSet.put(socket.assigns.chunk_index)
        item = %{item | known_chunks: known, updated_at: now()} |> with_progress(socket.assigns)
        items = replace_item(socket.assigns.items, item)
        assign(socket, items: items, feedback: {:ok, "Correct order."}, status: "Saved")

      true ->
        score =
          similarity(
            normalize_text(Enum.join(expected, " ")),
            normalize_text(Enum.join(got, " "))
          )

        assign(socket, feedback: {:error, "Not quite. #{score}% match. Try again."})
    end
  end

  defp move_chunk(socket, delta) do
    item = active_item(socket.assigns)

    if is_nil(item) do
      socket
    else
      total = total_chunks(item.body, socket.assigns)
      index = (socket.assigns.chunk_index + delta) |> clamp(0, max(total - 1, 0))

      socket =
        assign(socket,
          chunk_index: index,
          revealed: MapSet.new(),
          hidden: MapSet.new(),
          feedback: nil,
          answer: "",
          guesses: %{},
          order_pick: []
        )

      cond do
        socket.assigns.mode == "blanks" -> ensure_blanks(socket, true)
        socket.assigns.mode == "order" -> reset_order(socket)
        true -> socket
      end
    end
  end

  defp ensure_blanks(socket, force?) do
    item = active_item(socket.assigns)

    cond do
      is_nil(item) ->
        socket

      socket.assigns.mode != "blanks" ->
        socket

      not force? and MapSet.size(socket.assigns.hidden) > 0 ->
        socket

      true ->
        {start_idx, end_idx, _total, _count} = current_range(item, socket.assigns)
        pool = if end_idx > start_idx, do: Enum.to_list(start_idx..(end_idx - 1)), else: []
        take = max(1, round(length(pool) * (socket.assigns.hide_level / 100)))
        hidden = pool |> Enum.shuffle() |> Enum.take(take) |> MapSet.new()
        assign(socket, hidden: hidden, revealed: MapSet.new(), guesses: %{})
    end
  end

  defp reset_practice(socket) do
    socket =
      assign(socket,
        chunk_index: 0,
        hidden: MapSet.new(),
        revealed: MapSet.new(),
        answer: "",
        guesses: %{},
        order_pick: [],
        feedback: nil
      )

    if socket.assigns[:mode] == "order", do: reset_order(socket), else: socket
  end

  defp reset_order(socket),
    do: assign(socket, order_pick: [], revealed: MapSet.new(), hidden: MapSet.new(), guesses: %{})

  defp sync_active_form(socket) do
    case active_item(socket.assigns) do
      nil ->
        assign(socket, form: to_form(%{"title" => "", "body" => ""}, as: :text))

      item ->
        assign(socket, form: to_form(%{"title" => item.title, "body" => item.body}, as: :text))
    end
  end

  defp active_item(%{items: items, active_id: id}), do: Enum.find(items, &(&1.id == id))
  defp active_item(_), do: nil

  defp current_range(item, assigns) do
    count = unit_count(item.body, assigns)
    total = total_chunks(item.body, assigns)
    index = assigns.chunk_index |> clamp(0, max(total - 1, 0))
    start_idx = index * assigns.chunk_size
    end_idx = min(count, start_idx + assigns.chunk_size)
    {start_idx, end_idx, total, count}
  end

  defp total_chunks("", _assigns), do: 0

  defp total_chunks(body, assigns) do
    count = unit_count(body, assigns)
    size = max(assigns.chunk_size, 1)
    if count == 0, do: 0, else: ceil(count / size)
  end

  defp unit_count(body, %{chunk_unit: "lines"}), do: line_count(body)
  defp unit_count(body, _), do: word_count(body)

  defp word_count(body), do: body |> String.split(~r/\s+/, trim: true) |> length()

  defp tokens(body, %{chunk_unit: "lines"}) do
    body
    |> String.split(~r/(\n)/u, include_captures: true)
    |> Enum.reduce({[], 0, true}, fn part, {acc, idx, line_start} ->
      cond do
        part == "\n" ->
          {acc ++ [%{value: part, word?: false, index: nil}], idx, true}

        line_start and String.trim(part) != "" ->
          {acc ++ [%{value: part, word?: true, index: idx}], idx + 1, false}

        true ->
          {acc ++ [%{value: part, word?: false, index: nil}], idx, line_start}
      end
    end)
    |> elem(0)
  end

  defp tokens(body, _assigns) do
    Regex.scan(~r/\S+|\s+/u, body)
    |> List.flatten()
    |> Enum.reduce({[], 0}, fn part, {acc, idx} ->
      if String.match?(part, ~r/^\s+$/u) do
        {acc ++ [%{value: part, word?: false, index: nil}], idx}
      else
        {acc ++ [%{value: part, word?: true, index: idx}], idx + 1}
      end
    end)
    |> elem(0)
  end

  defp current_chunk_text(item, assigns) do
    {start_idx, end_idx, _total, _count} = current_range(item, assigns)

    item.body
    |> tokens(assigns)
    |> Enum.filter(&(&1.word? and &1.index >= start_idx and &1.index < end_idx))
    |> Enum.map_join(chunk_joiner(assigns), &String.trim(&1.value))
  end

  def current_chunk_words(item, assigns) do
    {start_idx, end_idx, _total, _count} = current_range(item, assigns)

    item.body
    |> tokens(assigns)
    |> Enum.filter(&(&1.word? and &1.index >= start_idx and &1.index < end_idx))
    |> Enum.map(&String.trim(&1.value))
  end

  def order_options(item, assigns) do
    current_chunk_words(item, assigns)
    |> Enum.with_index()
    |> Enum.sort_by(fn {w, i} ->
      {rem(:erlang.phash2({w, i, assigns.chunk_index, assigns.active_id}), 1000), i}
    end)
    |> Enum.map(&elem(&1, 0))
  end

  defp chunk_joiner(%{chunk_unit: "lines"}), do: "\n"
  defp chunk_joiner(_), do: " "

  defp with_progress(item, assigns) do
    total = total_chunks(item.body, assigns)
    known = item.known_chunks || MapSet.new()
    known = known |> Enum.filter(&(&1 < total)) |> MapSet.new()
    progress = if total == 0, do: 0, else: round(MapSet.size(known) / total * 100)
    %{item | known_chunks: known, progress: progress}
  end

  defp similarity(expected, got) do
    e = expected |> String.split(" ", trim: true)
    g = got |> String.split(" ", trim: true) |> MapSet.new()
    if e == [], do: 0, else: round(Enum.count(e, &MapSet.member?(g, &1)) / length(e) * 100)
  end

  defp normalize_text(text) do
    text
    |> String.downcase()
    |> String.replace(~r/[’']/u, "")
    |> String.replace(~r/[^\p{L}\p{N}\s]/u, " ")
    |> String.replace(~r/\s+/u, " ")
    |> String.trim()
  end

  defp first_letters(value) do
    value
    |> String.graphemes()
    |> Enum.reduce({[], false}, fn ch, {acc, seen} ->
      cond do
        String.match?(ch, ~r/[\p{L}\p{N}]/u) and not seen -> {acc ++ [ch], true}
        String.match?(ch, ~r/[\p{L}\p{N}]/u) -> {acc ++ ["•"], true}
        true -> {acc ++ [ch], seen}
      end
    end)
    |> elem(0)
    |> Enum.join()
  end

  defp toggle(set, value) do
    if MapSet.member?(set, value), do: MapSet.delete(set, value), else: MapSet.put(set, value)
  end

  defp replace_item(items, item),
    do: Enum.map(items, fn i -> if i.id == item.id, do: item, else: i end)

  defp merge_items(items, incoming) do
    Enum.reduce(incoming, items, fn item, acc ->
      if Enum.any?(acc, &(&1.id == item.id)), do: [%{item | id: id()} | acc], else: [item | acc]
    end)
  end

  def export_items(items) do
    Enum.map(items, fn item ->
      %{
        id: item.id,
        title: item.title,
        body: item.body,
        updated_at: item.updated_at,
        progress: item.progress,
        known_chunks: MapSet.to_list(item.known_chunks || MapSet.new())
      }
    end)
  end

  defp normalize_import(%{"items" => items}) when is_list(items),
    do: Enum.map(items, &normalize_item/1) |> Enum.filter(& &1)

  defp normalize_import(items) when is_list(items),
    do: Enum.map(items, &normalize_item/1) |> Enum.filter(& &1)

  defp normalize_import(%{"body" => _} = item), do: [normalize_item(item)] |> Enum.filter(& &1)
  defp normalize_import(_), do: []

  defp normalize_item(item) when is_map(item) do
    body = item |> Map.get("body", "") |> to_string() |> String.trim()

    if body == "" do
      nil
    else
      %{
        id: to_string(Map.get(item, "id") || id()),
        title:
          item
          |> Map.get("title", "Untitled")
          |> to_string()
          |> String.trim()
          |> blank_to("Untitled"),
        body: body,
        updated_at: now(),
        progress: 0,
        known_chunks: MapSet.new()
      }
    end
  end

  defp normalize_item(_), do: nil

  defp new_item(title, body) do
    %{
      id: id(),
      title: title,
      body: body,
      updated_at: now(),
      progress: 0,
      known_chunks: MapSet.new()
    }
  end

  defp sample_text do
    %{
      id: id(),
      title: "The Road Not Taken (opening)",
      body:
        "Two roads diverged in a yellow wood,\nAnd sorry I could not travel both\nAnd be one traveler, long I stood\nAnd looked down one as far as I could\nTo where it bent in the undergrowth;",
      updated_at: now(),
      progress: 0,
      known_chunks: MapSet.new()
    }
  end

  defp blank_to("", fallback), do: fallback
  defp blank_to(value, _fallback), do: value
  defp id, do: Integer.to_string(System.unique_integer([:positive]))
  defp now, do: DateTime.utc_now()
  defp clamp(n, min, max), do: n |> max(min) |> min(max)

  def mode_label("reveal"), do: "Reveal"
  def mode_label("slider"), do: "Slider"
  def mode_label("blanks"), do: "Fill blanks"
  def mode_label("first"), do: "First letters"
  def mode_label("type"), do: "Type"
  def mode_label("listen"), do: "Listen"
  def mode_label("order"), do: "Order"
  def mode_label(_), do: "Mode"

  def line_count(""), do: 0
  def line_count(body), do: body |> String.trim() |> String.split(~r/\n+/, trim: true) |> length()

  def blank_hint(value) do
    len = value |> String.graphemes() |> length() |> min(12)
    String.duplicate("•", max(len, 2))
  end

  def hidden_word?(%{mode: "reveal"} = assigns, index, _start_idx, end_idx),
    do: index >= end_idx and not MapSet.member?(assigns.revealed, index)

  def hidden_word?(%{mode: "slider"} = assigns, index, start_idx, end_idx) do
    in_chunk = index >= start_idx and index < end_idx
    cutoff = start_idx + round(max(end_idx - start_idx, 0) * (assigns.hide_level / 100))

    (index >= end_idx or (in_chunk and index < cutoff)) and
      not MapSet.member?(assigns.revealed, index)
  end

  def hidden_word?(%{mode: "first"}, _index, _start_idx, _end_idx), do: false

  def hidden_word?(%{mode: "blanks"} = assigns, index, start_idx, end_idx),
    do:
      index >= start_idx and index < end_idx and MapSet.member?(assigns.hidden, index) and
        not MapSet.member?(assigns.revealed, index)

  def hidden_word?(%{mode: "type"}, index, start_idx, end_idx),
    do: index >= end_idx or (index >= start_idx and index < end_idx)

  def hidden_word?(%{mode: "listen"}, index, _start_idx, end_idx), do: index >= end_idx

  def hidden_word?(%{mode: "order"}, index, start_idx, end_idx),
    do: (index >= start_idx and index < end_idx) or index >= end_idx

  def hidden_word?(_, _index, _start_idx, _end_idx), do: false

  def clickable_word?(%{mode: "reveal"}, index, _start_idx, end_idx, _hidden?),
    do: index >= end_idx

  def clickable_word?(%{mode: "slider"}, index, start_idx, end_idx, _hidden?),
    do: index >= start_idx and index < end_idx

  def clickable_word?(%{mode: "blanks"}, index, start_idx, end_idx, _hidden?),
    do: index >= start_idx and index < end_idx

  def clickable_word?(_, _index, _start_idx, _end_idx, _hidden?), do: false

  def word_class(assigns, index, start_idx, end_idx, hidden?, revealed?) do
    [
      if(index >= start_idx and index < end_idx and assigns.mode != "type",
        do: "is-active",
        else: nil
      ),
      if(hidden?, do: "is-hidden", else: nil),
      if(revealed?, do: "is-revealed", else: nil),
      if(index < start_idx, do: "is-past", else: nil),
      if(assigns.mode == "type" and index >= start_idx and index < end_idx,
        do: "is-gap",
        else: nil
      )
    ]
    |> Enum.filter(& &1)
    |> Enum.join(" ")
  end

  def display_word(%{mode: "type"}, value, index, start_idx, end_idx, _hidden?, _revealed?)
      when index >= start_idx and index < end_idx,
      do: mask_letters(value)

  def display_word(%{mode: "order"}, _value, index, start_idx, end_idx, _hidden?, _revealed?)
      when index >= start_idx and index < end_idx,
      do: "•••"

  def display_word(%{mode: "first"}, value, index, start_idx, end_idx, _hidden?, _revealed?)
      when index >= start_idx and index < end_idx,
      do: first_letters(value)

  def display_word(%{mode: "first"}, value, index, _start_idx, end_idx, _hidden?, _revealed?)
      when index >= end_idx,
      do: first_letters(value)

  def display_word(_assigns, value, _index, _start_idx, _end_idx, _hidden?, _revealed?), do: value

  defp mask_letters(value), do: Regex.replace(~r/[\p{L}\p{N}]/u, value, "_")

  attr :token, :map, required: true
  attr :ctx, :map, required: true
  attr :start_idx, :integer, required: true
  attr :end_idx, :integer, required: true

  def practice_token(%{token: %{word?: false, value: value}} = assigns) do
    assigns = assign(assigns, :value, value)

    ~H"""
    <span class="ws">{@value}</span>
    """
  end

  def practice_token(assigns) do
    %{token: token, ctx: ctx, start_idx: start_idx, end_idx: end_idx} = assigns
    hidden? = hidden_word?(ctx, token.index, start_idx, end_idx)
    revealed? = MapSet.member?(ctx.revealed, token.index)

    assigns =
      assign(assigns,
        text: display_word(ctx, token.value, token.index, start_idx, end_idx, hidden?, revealed?),
        class: word_class(ctx, token.index, start_idx, end_idx, hidden?, revealed?),
        disabled: not clickable_word?(ctx, token.index, start_idx, end_idx, hidden?)
      )

    ~H"""
    <button
      phx-no-format
      type="button"
      class={"word #{@class}"}
      phx-click="toggle_word"
      phx-value-index={@token.index}
      disabled={@disabled}
    >{@text}</button>
    """
  end

  def fill_token(%{token: %{word?: false, value: value}} = assigns) do
    assigns = assign(assigns, :value, value)

    ~H"""
    <span class="ws">{@value}</span>
    """
  end

  def fill_token(assigns) do
    %{token: token, ctx: ctx, start_idx: start_idx, end_idx: end_idx} = assigns

    in_section? = token.index >= start_idx and token.index < end_idx

    hidden? =
      in_section? and MapSet.member?(ctx.hidden, token.index) and
        not MapSet.member?(ctx.revealed, token.index)

    revealed? = MapSet.member?(ctx.revealed, token.index)

    if hidden? do
      assigns =
        assign(assigns,
          guess: Map.get(ctx.guesses, to_string(token.index), ""),
          placeholder: blank_hint(token.value)
        )

      ~H"""
      <input
        phx-no-format
        type="text"
        name={"g[#{@token.index}]"}
        class="blank-input"
        style={"width: #{max(String.length(@token.value) + 1, 4)}ch"}
        autocomplete="off"
        spellcheck="false"
        value={@guess}
        placeholder={@placeholder}
        aria-label={"Word #{@token.index + 1}"}
      />
      """
    else
      assigns =
        assign(assigns,
          class:
            "word inline-word #{if(in_section?, do: "is-active", else: "")} #{if(revealed?, do: "is-revealed", else: "")}"
        )

      ~H"""
      <span phx-no-format class={@class}>{@token.value}</span>
      """
    end
  end
end
