import Swal from "sweetalert2";

// Shared confirmation dialog (SweetAlert2) — use this instead of window.confirm.
// Resolves true when the user confirms.
export async function confirmAction({
    title = "Are you sure?",
    text = "",
    confirmText = "Yes, continue",
    cancelText = "Cancel",
    danger = true,
    icon = "warning",
} = {}) {
    const res = await Swal.fire({
        title,
        text,
        icon,
        showCancelButton: true,
        confirmButtonText: confirmText,
        cancelButtonText: cancelText,
        confirmButtonColor: danger ? "#e11d48" : "#14b8a6",
        cancelButtonColor: "#64748b",
        reverseButtons: true,
        focusCancel: danger,
    });
    return !!res.isConfirmed;
}
